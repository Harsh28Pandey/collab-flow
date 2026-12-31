const File = require("../models/file.model.js");
const mongoose = require("mongoose");
const Project = require("../models/project.model.js");
const { resolveOrCreateTeamForUser } = require("../utils/teamHelper.js");

const imagekit = require("../config/imagekit.js");

const getFileType = (mimeType) => {

    if (mimeType.startsWith("image/")) {
        return "image";
    }

    if (mimeType.startsWith("video/")) {
        return "video";
    }

    if (mimeType === "application/pdf") {
        return "pdf";
    }

    return "document";
};

exports.uploadFile = async (req, res) => {

    try {

        const { title, projectId } = req.body;

        if (!req.file) {

            return res.status(400).json({
                success: false,
                message: "File missing",
            });
        }

        // Upload to ImageKit
        const uploadedFile =
            await imagekit.upload({

                file:
                    req.file.buffer,

                fileName:
                    Date.now() +
                    "-" +
                    req.file.originalname,

                folder:
                    "/collab-flow-files",
            });

        if (!req.user.teamId && req.user.teamCode) {
            await resolveOrCreateTeamForUser(req.user);
        }

        // Save to DB
        const newFile = await File.create({

            title,

            originalName:
                req.file.originalname,

            fileUrl:
                uploadedFile.url,

            publicId:
                uploadedFile.fileId,

            fileType:
                getFileType(
                    req.file.mimetype
                ),

            mimeType:
                req.file.mimetype,

            size:
                req.file.size,

            project:
                projectId,

            uploadedBy:
                req.user._id,

            teamId:
                req.user.teamId,

            teamCode:
                req.user.teamCode,
        });

        const populatedFile =
            await File.findById(
                newFile._id
            ).populate(
                "uploadedBy",
                "name email profileImageUrl role"
            );

        // ✅ NEW — non-breaking hook: if this projectId is a real Project (Manage Projects feature),
        // log the upload on that project's Activity timeline. Wrapped in try/catch so it can NEVER
        // fail or slow down the existing upload flow (e.g. old File Manager passes an admin's user id
        // as projectId, which simply won't match any Project and will be silently skipped).
        try {
            if (projectId && mongoose.isValidObjectId(projectId)) {
                const project = await Project.findById(projectId);
                if (project) {
                    project.activityLog.unshift({
                        message: `${req.user.name} uploaded "${req.file.originalname}"`,
                        type: "file_uploaded",
                        user: req.user._id
                    });
                    await project.save();
                }
            }
        } catch (activityError) {
            console.log("Project activity log skipped:", activityError.message);
        }

        res.status(201).json({

            success: true,

            file: populatedFile,
        });

    } catch (error) {

        console.log(error);

        res.status(500).json({
            success: false,
            message: error.message,
        });
    }
};

const User = require("../models/user.model.js");

exports.getProjectFiles = async (req, res) => {

    try {

        const currentUser = req.user;

        let adminId;

        if (currentUser.role === "admin") {

            adminId = currentUser._id;

        } else {

            const admin = await User.findOne({
                role: "admin",
                teamCode: currentUser.teamCode,
            });

            if (!admin) {
                return res.status(404).json({
                    success: false,
                    message: "Admin not found",
                });
            }

            adminId = admin._id;
        }

        if (!currentUser.teamId && currentUser.teamCode) {
            await resolveOrCreateTeamForUser(currentUser);
        }

        const files = await File.find({
            teamId: currentUser.teamId,
            $or: [
                { project: adminId },
                { sharedWith: currentUser._id },
            ],
        })
            .populate(
                "uploadedBy",
                "name email profileImageUrl role"
            )
            .sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            files,
        });

    } catch (error) {

        res.status(500).json({
            success: false,
            message: error.message,
        });
    }
};

exports.deleteFile = async (req, res) => {

    try {

        const file =
            await File.findById(
                req.params.fileId
            );

        if (!file) {

            return res.status(404).json({
                success: false,
                message: "File not found",
            });
        }

        if (String(file.teamId) !== String(req.user.teamId)) {
            return res.status(403).json({
                success: false,
                message: "Access denied: cross-team file",
            });
        }

        // Delete from ImageKit
        await imagekit.deleteFile(
            file.publicId
        );

        // Delete from DB
        await File.findByIdAndDelete(
            file._id
        );

        res.status(200).json({

            success: true,

            message:
                "File deleted successfully",
        });

    } catch (error) {

        console.log(error);

        res.status(500).json({
            success: false,
            message: error.message,
        });
    }
};