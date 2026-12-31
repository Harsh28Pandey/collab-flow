const Task = require("../models/task.model.js");
const Group = require("../models/group.model.js");
const File = require("../models/file.model.js");
const Poll = require("../models/poll.model.js");
const User = require("../models/user.model.js");
// ✅ NEW — needed only for the optional Project <-> Task activity-log hooks below.
const Project = require("../models/project.model.js");
const { sendTaskNotificationEmail } = require("../emailVerify/verifyMail.js");
const { createBulkNotifications, createNotification, recordActivity, recordAudit } = require("../services/notificationService.js");
const { resolveOrCreateTeamForUser } = require("../utils/teamHelper.js");

// ✅ NEW — safe helper, never throws, never blocks a task response.
// Pushes an activity entry onto a project's timeline only if the task actually has a project attached.
const pushProjectActivity = async (projectId, message, type, userId) => {
    if (!projectId) return;
    try {
        await Project.findByIdAndUpdate(projectId, {
            $push: {
                activityLog: {
                    $each: [{ message, type, user: userId, createdAt: new Date() }],
                    $position: 0
                }
            }
        });
    } catch (error) {
        console.log("Project activity log skipped:", error.message);
    }
};

/**
 * @desc Get all tasks (Admin: all, User: only assigned tasks)
 * @route GET /api/tasks/
 * @access Private
*/
const getTasks = async (req, res) => {
    try {
        // ✅ search, sortBy, sortOrder add karo
        // ✅ NEW — optional `project` filter (used by Manage Projects / My Projects "Tasks" tab)
        const { status, search, sortBy, sortOrder, project } = req.query;
        const teamCode = req.user.teamCode;
        let filter = { teamCode };

        if (status) {
            filter.status = status;
        }

        // ✅ Search filter add karo
        if (search) {
            filter.title = { $regex: search, $options: "i" };
        }

        // ✅ NEW — filter tasks belonging to a specific project (non-breaking, only applied if passed)
        if (project) {
            filter.project = project;
        }

        // ✅ Sort logic add karo
        let sort = { createdAt: -1 };  // default — newest first
        if (sortBy === "dueDate") sort = { dueDate: sortOrder === "asc" ? 1 : -1 };
        if (sortBy === "priority") sort = { priority: sortOrder === "asc" ? 1 : -1 };
        if (sortBy === "status") sort = { status: sortOrder === "asc" ? 1 : -1 };

        let tasks;

        if (req.user.role === "admin") {
            // ✅ .sort(sort) add karo
            tasks = await Task.find(filter).sort(sort).populate(
                "assignedTo",
                "name email profileImageUrl"
            );
        } else {
            // ✅ .sort(sort) add karo
            tasks = await Task.find({ ...filter, assignedTo: req.user._id }).sort(sort).populate(
                "assignedTo",
                "name email profileImageUrl"
            );
        }

        //* add completed todoChecklist count to each task
        tasks = await Promise.all(
            tasks.map(async (task) => {
                const completedCount = task.todoChecklist.filter(
                    (item) => item.completed
                ).length;
                return { ...task._doc, completedTodoCount: completedCount };
            })
        );

        //* status summary counts
        const allTasks = await Task.countDocuments(
            req.user.role === "admin"
                ? { teamCode }
                : { teamCode, assignedTo: req.user._id }
        );
        const pendingTasks = await Task.countDocuments({
            teamCode,
            status: "Pending",
            ...(req.user.role !== "admin" && { assignedTo: req.user._id })
        });
        const inProgressTasks = await Task.countDocuments({
            teamCode,
            status: "In Progress",
            ...(req.user.role !== "admin" && { assignedTo: req.user._id })
        });
        const completedTasks = await Task.countDocuments({
            teamCode,
            status: "Completed",
            ...(req.user.role !== "admin" && { assignedTo: req.user._id })
        });

        res.json({
            tasks,
            statusSummary: {
                all: allTasks,
                pendingTasks,
                inProgressTasks,
                completedTasks
            }
        });

    } catch (error) {
        res.status(500).json({
            message: "Server error",
            error: error.message
        });
    }
};

/**
 * @desc Get task by ID
 * @route GET /api/tasks/:id
 * @access Private (admin only)
*/
const getTaskById = async (req, res) => {
    try {
        const task = await Task.findById(req.params.id)
            .populate("assignedTo", "name email profileImageUrl")
            .populate("comments.author", "name email profileImageUrl role");

        if (!task) {
            return res.status(404).json({
                message: "Task not found"
            });
        }

        // ✅ teamCode authorization check add karo
        if (task.teamCode !== req.user.teamCode) {
            return res.status(403).json({ message: "Not authorized" });
        }

        res.json(task);

    } catch (error) {
        res.status(500).json({
            message: "Server error",
            error: error.message
        });
    }
};

/**
 * @desc Create a new task (admin only)
 * @route POST /api/tasks/
 * @access Private (admin)
*/
const createTask = async (req, res) => {
    try {
        // ✅ NEW — optional `project` field (Manage Projects feature). Everything else unchanged.
        const { title, description, priority, dueDate, assignedTo, attachments, todoChecklist, project } = req.body;

        if (!Array.isArray(assignedTo)) {
            return res.status(400).json({
                message: "Assigned to must be an array of user IDs"
            });
        }

        if (!req.user.teamId && req.user.teamCode) {
            await resolveOrCreateTeamForUser(req.user);
        }

        // Ensure assigned users belong to the same team
        const validAssignees = await User.find({
            _id: { $in: assignedTo },
            teamCode: req.user.teamCode,
        }).select("_id name email");

        const task = await Task.create({
            title,
            description,
            priority,
            dueDate,
            assignedTo: validAssignees.map((u) => u._id),
            createdBy: req.user._id,
            teamId: req.user.teamId,
            teamCode: req.user.teamCode,
            todoChecklist,
            attachments,
            project: project || null
        });

        const io = req.app.get("io");
        if (validAssignees.length > 0 && req.user.teamId) {
            await createBulkNotifications({
                io,
                teamId: req.user.teamId,
                recipients: validAssignees.map((u) => u._id),
                sender: req.user._id,
                category: "task",
                type: "task_assigned",
                title: `New task assigned: ${title}`,
                description: `${req.user.name} assigned "${title}" (${priority || "Medium"} priority) to you.`,
                relatedEntity: {
                    kind: "task",
                    id: String(task._id),
                    link: `/user/task-details/${task._id}`,
                },
                dedupeKey: `taskassign:${task._id}`,
            });
        }

        if (req.user.teamId) {
            await recordActivity({
                io,
                teamId: req.user.teamId,
                actor: req.user._id,
                type: "task_created",
                title: `Created task "${title}"`,
                description: `Assigned to ${validAssignees.length} member(s)`,
                relatedEntity: { kind: "task", id: String(task._id), link: `/admin/tasks` },
            });
            await recordAudit({
                teamId: req.user.teamId,
                actor: req.user._id,
                action: "TASK_CREATED",
                targetType: "Task",
                targetId: task._id,
                metadata: { title, assigneeCount: validAssignees.length },
            });
        }

        // ✅ NEW — log this on the project's activity timeline (only if a project was picked)
        if (project) {
            await pushProjectActivity(
                project,
                `Task "${title}" created by ${req.user.name}`,
                "task_created",
                req.user._id
            );
        }

        try {
            if (assignedTo && assignedTo.length > 0) {
                const assignedUsers = await User.find({ _id: { $in: assignedTo } });

                // Project ka naam nikalne ke liye
                let projectName = "Standalone Task";
                if (project) {
                    const projDoc = await Project.findById(project);
                    if (projDoc) projectName = projDoc.name;
                }

                // Sabhi assigned members ko mail bhej rahe hain
                assignedUsers.forEach(u => {
                    sendTaskNotificationEmail({
                        email: u.email,
                        name: u.name,
                        taskTitle: title,
                        taskDescription: description,
                        priority: priority,
                        dueDate: dueDate,
                        assignedBy: req.user.name,
                        projectName: projectName
                    });
                });
            }
        } catch (mailErr) {
            console.error("Error sending task assignment emails:", mailErr.message);
        }

        res.status(201).json({
            message: "Task created successfully",
            task
        });

    } catch (error) {
        res.status(500).json({
            message: "Server error",
            error: error.message
        });
    }
};

/**
 * @desc Update task details
 * @route PUT /api/tasks/:id
 * @access Private
*/
const updateTask = async (req, res) => {
    try {
        const task = await Task.findById(req.params.id);

        if (!task) {
            return res.status(404).json({
                message: "Task not found"
            });
        }

        if (task.teamCode !== req.user.teamCode) {
            return res.status(403).json({ message: "Access denied: cross-team task" });
        }

        task.title = req.body.title || task.title;
        task.description = req.body.description || task.description;
        task.priority = req.body.priority || task.priority;
        task.dueDate = req.body.dueDate || task.dueDate;
        task.todoChecklist = req.body.todoChecklist || task.todoChecklist;
        task.attachments = req.body.attachments || task.attachments;

        if (req.body.project !== undefined) {
            task.project = req.body.project || null;
        }

        if (req.body.assignedTo) {
            if (!Array.isArray(req.body.assignedTo)) {
                return res.status(400).json({
                    message: "Assigned to must be an array of user IDs"
                });
            }
            task.assignedTo = req.body.assignedTo;
        }

        const updatedTask = await task.save();

        try {
            if (task.assignedTo && task.assignedTo.length > 0) {
                const assignedUsers = await User.find({ _id: { $in: task.assignedTo } });

                // Project ka naam nikalne ke liye
                let projectName = "Standalone Task";
                if (task.project) {
                    const projDoc = await Project.findById(task.project);
                    if (projDoc) projectName = projDoc.name;
                }

                for (const u of assignedUsers) {
                    try {
                        await sendTaskNotificationEmail({
                            email: u.email,
                            name: u.name,
                            taskTitle: task.title,
                            taskDescription: task.description,
                            priority: task.priority,
                            dueDate: task.dueDate,
                            assignedBy: req.user.name,
                            projectName: projectName
                        });
                    } catch (singleMailErr) {
                        console.error(`Email failed for ${u.email}:`, singleMailErr.message);
                    }
                }
            }
        } catch (mailErr) {
            console.error("Error sending task assignment emails:", mailErr.message);
        }

        const io = req.app.get("io");
        if (task.teamId) {
            const teamAdmins = await User.find({ teamId: task.teamId, role: "admin", status: { $ne: "suspended" } }).select("_id");
            const recipients = [
                ...(task.assignedTo || []).map(String),
                ...(req.user.role !== "admin" ? teamAdmins.map((a) => String(a._id)) : []),
            ];
            await createBulkNotifications({
                io,
                teamId: task.teamId,
                recipients,
                sender: req.user._id,
                category: "task",
                type: "task_updated",
                title: `Task updated: ${task.title}`,
                description: `${req.user.name} updated "${task.title}".`,
                relatedEntity: { kind: "task", id: String(task._id), link: `/user/task-details/${task._id}` },
            });
            await recordActivity({
                io,
                teamId: task.teamId,
                actor: req.user._id,
                type: "task_updated",
                title: `Updated task "${task.title}"`,
                relatedEntity: { kind: "task", id: String(task._id), link: `/admin/tasks` },
            });
        }

        // ✅ Response mail-sending try/catch ke bahar, updateTask ke main try ke andar
        res.json({
            message: "Task updated successfully",
            updatedTask
        });

    } catch (error) {
        res.status(500).json({
            message: "Server error",
            error: error.message
        });
    }
};

/**
 * @desc Delete a task (admin only)
 * @route DELETE /api/tasks/:id
 * @access Private (admin)
*/
const deleteTask = async (req, res) => {
    try {
        const task = await Task.findById(req.params.id);

        if (!task) {
            return res.status(404).json({
                message: "Task not found"
            });
        }

        if (task.teamCode !== req.user.teamCode) {
            return res.status(403).json({ message: "Access denied: cross-team task" });
        }

        const taskTitle = task.title;
        const assignedRecipients = (task.assignedTo || []).map(String);
        const taskTeamId = task.teamId;

        await task.deleteOne();

        const io = req.app.get("io");
        if (taskTeamId) {
            if (assignedRecipients.length > 0) {
                await createBulkNotifications({
                    io,
                    teamId: taskTeamId,
                    recipients: assignedRecipients,
                    sender: req.user._id,
                    category: "task",
                    type: "task_deleted",
                    title: `Task deleted: ${taskTitle}`,
                    description: `${req.user.name} removed the task "${taskTitle}".`,
                    relatedEntity: { kind: "task", id: String(req.params.id), link: "/tasks" },
                });
            }
            await recordActivity({
                io,
                teamId: taskTeamId,
                actor: req.user._id,
                type: "task_deleted",
                title: `Deleted task "${taskTitle}"`,
                relatedEntity: { kind: "task", id: String(req.params.id), link: "/admin/tasks" },
            });
        }

        res.json({
            message: "Task deleted successfully"
        });

    } catch (error) {
        res.status(500).json({
            message: "Server error",
            error: error.message
        });
    }
};

/**
 * @desc Bulk delete tasks (admin only)
 * @route DELETE /api/tasks/bulk-delete
 * @access Private (admin)
*/
// ✅ Ye poora naya function add karo getTaskById ke baad
const bulkDeleteTasks = async (req, res) => {
    try {
        const { taskIds } = req.body;
        const teamCode = req.user.teamCode;

        if (!Array.isArray(taskIds) || taskIds.length === 0) {
            return res.status(400).json({ message: "taskIds array is required" });
        }

        await Task.deleteMany({
            _id: { $in: taskIds },
            teamCode  // sirf usi team ke tasks delete honge
        });

        res.json({ message: `${taskIds.length} tasks deleted successfully` });

    } catch (error) {
        res.status(500).json({ message: "Server error", error: error.message });
    }
};

/**
 * @desc Update task status
 * @route PUT /api/tasks/:id/status
 * @access Private
*/
const updateTaskStatus = async (req, res) => {
    try {
        const task = await Task.findById(req.params.id);

        if (!task) {
            return res.status(404).json({
                message: "Task not found"
            });
        }

        const isAssigned = task.assignedTo.some(
            (userId) => userId.toString() === req.user._id.toString()
        );

        if (!isAssigned && req.user.role !== "admin") {
            return res.status(403).json({
                message: "Not authorized"
            });
        }

        const oldStatus = task.status;
        task.status = req.body.status || task.status;

        if (task.status === "Completed") {
            task.todoChecklist.forEach((item) => (item.completed = true));
            task.progress = 100;
        }

        await task.save();

        // ✅ NEW — log status change on the linked project's activity timeline (only if a project is linked)
        if (task.project && oldStatus !== task.status) {
            await pushProjectActivity(
                task.project,
                task.status === "Completed"
                    ? `Task "${task.title}" completed by ${req.user.name}`
                    : `Task "${task.title}" marked as ${task.status} by ${req.user.name}`,
                task.status === "Completed" ? "task_completed" : "task_status_changed",
                req.user._id
            );
        }

        if (oldStatus !== task.status && task.teamId) {
            const io = req.app.get("io");
            const teamAdmins = await User.find({ teamId: task.teamId, role: "admin", status: { $ne: "suspended" } }).select("_id");
            const recipients = [
                ...(task.assignedTo || []).map(String),
                ...(task.createdBy || []).map(String),
                ...teamAdmins.map((a) => String(a._id)),
            ];
            const isCompleted = task.status === "Completed";
            await createBulkNotifications({
                io,
                teamId: task.teamId,
                recipients,
                sender: req.user._id,
                category: "task",
                type: isCompleted ? "task_completed" : "task_status_changed",
                title: isCompleted ? `Task completed: ${task.title}` : `Task status updated: ${task.title}`,
                description: `${req.user.name} marked "${task.title}" as ${task.status}.`,
                relatedEntity: { kind: "task", id: String(task._id), link: `/user/task-details/${task._id}` },
            });
            await recordActivity({
                io,
                teamId: task.teamId,
                actor: req.user._id,
                type: isCompleted ? "task_completed" : "task_updated",
                title: isCompleted ? `Completed task "${task.title}"` : `Marked "${task.title}" as ${task.status}`,
                relatedEntity: { kind: "task", id: String(task._id), link: `/admin/tasks` },
            });
        }

        res.json({
            message: "Task status updated successfully",
            task
        });

    } catch (error) {
        res.status(500).json({
            message: "Server error",
            error: error.message
        });
    }
};

/**
 * @desc Update task check list
 * @route PUT /api/tasks/:id/todo
 * @access Private
*/
const updateTaskChecklist = async (req, res) => {
    try {
        const { todoChecklist } = req.body;
        const task = await Task.findById(req.params.id);

        if (!task) {
            return res.status(404).json({
                message: "Task not found"
            });
        }

        if (!task.assignedTo.includes(req.user._id) && req.user.role !== "admin") {
            return res.status(403).json({
                message: "Not authorized to updated checklist"
            });
        }

        task.todoChecklist = todoChecklist;  //* replace with updated checklist

        //* Auto-update progress based on checklist completion
        const completedCount = task.todoChecklist.filter(
            (item) => item.completed
        ).length;

        const totalItems = task.todoChecklist.length;
        task.progress = totalItems > 0 ? Math.round((completedCount / totalItems) * 100) : 0;

        //* Auto-mark task as completed if all items are checked
        if (task.progress === 100) {
            task.status = "Completed";
        } else if (task.progress > 0) {
            task.status = "In Progress";
        } else {
            task.progress = "Pending";
        }

        await task.save();
        const updatedTask = await Task.findById(req.params.id).populate(
            "assignedTo",
            "name email profileImageUrl"
        );

        // ✅ NEW — log completion via checklist on the linked project's activity timeline
        if (task.project && task.status === "Completed") {
            await pushProjectActivity(
                task.project,
                `Task "${task.title}" completed by ${req.user.name}`,
                "task_completed",
                req.user._id
            );
        }

        res.json({
            message: "Task checklist updated successfully",
            task: updatedTask
        });

    } catch (error) {
        res.status(500).json({
            message: "Server error",
            error: error.message
        });
    }
};

/**
 * @desc Dashboard data (admin only)
 * @route GET /api/tasks/dashboard-data
 * @access Private
*/
const getDashboardData = async (req, res) => {
    try {
        const teamCode = req.user.teamCode;

        //* fetch statistics
        const totalTasks = await Task.countDocuments({ teamCode });
        const pendingTasks = await Task.countDocuments({ teamCode, status: "Pending" });
        const completedTasks = await Task.countDocuments({ teamCode, status: "Completed" });
        const overdueTasks = await Task.countDocuments({
            teamCode,
            status: { $ne: "Completed" },
            dueDate: { $lt: new Date() },
        });

        //* ensure all possible statuses are included
        const taskStatuses = ["Pending", "In Progress", "Completed"];
        const taskDistributionRaw = await Task.aggregate([
            { $match: { teamCode } },
            {
                $group: {
                    _id: "$status",
                    count: { $sum: 1 },
                },
            },
        ]);

        const taskDistribution = taskStatuses.reduce((acc, status) => {
            const formattedKey = status.replace(/\s+/g, "");  //* remove spaces for response keys
            acc[formattedKey] = taskDistributionRaw.find((item) => item._id === status)?.count || 0;
            return acc;
        }, {});
        taskDistribution["All"] = totalTasks;  //* add total count to taskDistrbution

        //* ensure all priority levels are included
        const taskPriorities = ["Low", "Medium", "High"];
        const taskPriorityLevelsRaw = await Task.aggregate([
            { $match: { teamCode } },
            {
                $group: {
                    _id: "$priority",
                    count: { $sum: 1 },
                },
            },
        ]);
        const taskPriorityLevels = taskPriorities.reduce((acc, priority) => {
            acc[priority] = taskPriorityLevelsRaw.find((item) => item._id === priority)?.count || 0;
            return acc;
        }, {});

        //* fetch recent 10 tasks
        const recentTasks = await Task.find({ teamCode })
            .sort({ createdAt: -1 })
            .limit(10)
            .select("title status priority dueDate createdAt");

        // Groups
        const totalGroups = await Group.countDocuments({
            teamCode
        });

        // Files
        const totalFiles = await File.countDocuments();

        // Polls
        const activePolls = await Poll.countDocuments({
            teamCode,
            status: "active"
        });

        const closedPolls = await Poll.countDocuments({
            teamCode,
            status: "expired"
        });

        res.status(200).json({
            statistics: {
                totalTasks,
                pendingTasks,
                completedTasks,
                overdueTasks,
            },

            overview: {
                totalGroups,
                totalFiles,
                activePolls,
                closedPolls,
            },

            charts: {
                taskDistribution,
                taskPriorityLevels,
            },

            recentTasks,
        });

    } catch (error) {
        res.status(500).json({
            message: "Server error",
            error: error.message
        });
    }
};

/**
 * @desc Dashboard data (user-specific)
 * @route /api/tasks/user-dashboard-data
 * @access Private
*/
const getUserDashboardData = async (req, res) => {
    try {
        const userId = req.user._id;  //* only fetch data for the logged-in user
        const teamCode = req.user.teamCode;

        //* fetch statistics for user-specific tasks
        const totalTasks = await Task.countDocuments({ teamCode, assignedTo: userId });
        const pendingTasks = await Task.countDocuments({ teamCode, assignedTo: userId, status: "Pending" });
        const completedTasks = await Task.countDocuments({ teamCode, assignedTo: userId, status: "Completed" });
        const overdueTasks = await Task.countDocuments({
            teamCode,
            assignedTo: userId,
            status: { $ne: "Completed" },
            dueDate: { $lt: new Date() },
        });

        //* task distribution by status
        const taskStatuses = ["Pending", "In Progress", "Completed"];

        const totalGroups = await Group.countDocuments({
            teamCode,
            "members.user": userId
        });

        const totalFiles = await File.countDocuments();

        const activePolls = await Poll.countDocuments({
            teamCode,
            status: "active"
        });

        const closedPolls = await Poll.countDocuments({
            teamCode,
            status: "expired"
        });

        const taskDistributionRaw = await Task.aggregate([
            { $match: { teamCode, assignedTo: userId } },
            { $group: { _id: "$status", count: { $sum: 1 } } },
        ]);

        const taskDistribution = taskStatuses.reduce((acc, status) => {
            const formattedKey = status.replace(/\s+/g, "");
            acc[formattedKey] = taskDistributionRaw.find((item) => item._id === status)?.count || 0;
            return acc;
        }, {});
        taskDistribution["All"] = totalTasks;

        //* task distribution by priority
        const taskPriorities = ["Low", "Medium", "High"];
        const taskPriorityLevelsRaw = await Task.aggregate([
            { $match: { teamCode, assignedTo: userId } },
            { $group: { _id: "$priority", count: { $sum: 1 } } },
        ]);

        const taskPriorityLevels = taskPriorities.reduce((acc, priority) => {
            acc[priority] = taskPriorityLevelsRaw.find((item) => item._id === priority)?.count || 0;
            return acc;
        }, {});

        //* fetch recent 10 tasks for the logged-in user
        const recentTasks = await Task.find({ teamCode, assignedTo: userId })
            .sort({ createdAt: -1 })
            .limit(10)
            .select("title status priority dueDate createdAt");

        res.status(200).json({
            overview: {
                totalGroups,
                totalFiles,
                activePolls,
                closedPolls,
            },
            statistics: {
                totalTasks,
                pendingTasks,
                completedTasks,
                overdueTasks
            },
            charts: {
                taskDistribution,
                taskPriorityLevels
            },
            recentTasks
        })

    } catch (error) {
        res.status(500).json({
            message: "Server error",
            error: error.message
        });
    }
};

const addTaskComment = async (req, res) => {
    try {
        const { text, mentions = [], replyTo = null } = req.body;
        if (!text || !text.trim()) {
            return res.status(400).json({ message: "Comment text is required" });
        }

        const task = await Task.findById(req.params.id);
        if (!task) return res.status(404).json({ message: "Task not found" });
        if (task.teamCode !== req.user.teamCode && String(task.teamId) !== String(req.user.teamId)) {
            return res.status(403).json({ message: "Not authorized" });
        }

        task.comments.push({
            author: req.user._id,
            text: text.trim(),
            mentions: Array.isArray(mentions) ? mentions : [],
            replyTo: replyTo || null,
        });
        await task.save();

        const updated = await Task.findById(task._id)
            .populate("comments.author", "name email profileImageUrl role")
            .lean();
        const newComment = updated.comments[updated.comments.length - 1];

        const io = req.app.get("io");
        const notifyRecipients = new Set([
            ...(task.assignedTo || []).map(String),
            ...(task.createdBy || []).map(String),
            ...(Array.isArray(mentions) ? mentions.map(String) : []),
        ]);
        notifyRecipients.delete(String(req.user._id));

        if (task.teamId && notifyRecipients.size > 0) {
            await createBulkNotifications({
                io,
                teamId: task.teamId,
                recipients: Array.from(notifyRecipients),
                sender: req.user._id,
                category: "task",
                type: "task_comment",
                title: `New comment on "${task.title}"`,
                description: `${req.user.name}: ${text.trim().slice(0, 120)}`,
                relatedEntity: {
                    kind: "task",
                    id: String(task._id),
                    link: `/user/task-details/${task._id}`,
                },
            });
        }

        if (io && task.teamId) {
            io.to(`team:${task.teamId}`).emit("task:comment", {
                taskId: String(task._id),
                comment: newComment,
            });
        }

        res.status(201).json({ comment: newComment });
    } catch (error) {
        res.status(500).json({ message: "Failed to add comment", error: error.message });
    }
};

const deleteTaskComment = async (req, res) => {
    try {
        const task = await Task.findById(req.params.id);
        if (!task) return res.status(404).json({ message: "Task not found" });
        if (task.teamCode !== req.user.teamCode && String(task.teamId) !== String(req.user.teamId)) {
            return res.status(403).json({ message: "Not authorized" });
        }

        const comment = task.comments.id(req.params.commentId);
        if (!comment) return res.status(404).json({ message: "Comment not found" });
        if (String(comment.author) !== String(req.user._id) && req.user.role !== "admin") {
            return res.status(403).json({ message: "Not authorized to delete this comment" });
        }

        comment.deleteOne();
        await task.save();
        res.status(200).json({ ok: true });
    } catch (error) {
        res.status(500).json({ message: "Failed to delete comment", error: error.message });
    }
};

module.exports = { getTasks, getTaskById, createTask, updateTask, deleteTask, bulkDeleteTasks, updateTaskStatus, updateTaskChecklist, getDashboardData, getUserDashboardData, addTaskComment, deleteTaskComment };