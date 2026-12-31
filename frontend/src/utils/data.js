import {
    LuLayoutDashboard, LuUsers, LuClipboardCheck, LuSquarePlus, LuLogOut, LuMessageSquare, LuListTodo, LuClock, LuSettings, LuWallet, LuCalendar, LuFolderClosed, LuCircleUser, LuUmbrella, LuCalendarCheck, LuVideo, LuFolderKanban, LuChartNoAxesCombined, LuActivity
} from "react-icons/lu";

export const SIDE_MENU_DATA = [
    {
        id: "01",
        label: "Dashboard",
        icon: LuLayoutDashboard,
        path: "/admin/dashboard",
    },
    {
        id: "02",
        label: "Manage Tasks",
        icon: LuClipboardCheck,
        path: "/admin/tasks",
    },
    {
        id: "03",
        label: "Manage Projects",
        icon: LuFolderKanban,
        path: "/admin/projects",
    },
    {
        id: "04",
        label: "Create Task",
        icon: LuSquarePlus,
        path: "/admin/create-task",
    },
    {
        id: "05",
        label: "My Teammates",
        icon: LuUsers,
        path: "/admin/teammates",
    },
    {
        id: "06",
        label: "Messaging",
        icon: LuMessageSquare,
        path: "/admin/messaging",
    },
    {
        id: "07",
        label: "Team Hub",
        icon: LuActivity,
        path: "/admin/team-hub",
    },
    {
        id: "08",
        label: "Manage Polls",
        icon: LuListTodo,
        path: "/admin/polls",
    },
    {
        id: "08",
        label: "Expenses",
        icon: LuWallet,
        path: "/admin/expenses",
    },
    {
        id: "09",
        label: "Manage Holidays",
        icon: LuCalendarCheck,
        path: "/admin/holidays",
    },
    {
        id: "10",
        label: "File Manager",
        icon: LuFolderClosed,
        path: "/admin/file-manager"
    },
    {
        id: "11",
        label: "Team Meetings",
        icon: LuVideo,
        path: "/admin/team-meetings",
    },
    {
        id: "12",
        label: "Calendar",
        icon: LuCalendar,
        path: "/admin/calendar"
    },
    {
        id: "13",
        label: "Timesheet",
        icon: LuClock,
        path: "/admin/timesheet"
    },
    {
        id: "14",
        label: "Analytics",
        icon: LuChartNoAxesCombined,
        path: "/admin/insights"
    },
    {
        id: "15",
        label: "Settings",
        icon: LuSettings,
        path: "/admin/settings"
    },
    {
        id: "16",
        label: "Logout",
        icon: LuLogOut,
        path: "logout",
    },
];

export const SIDE_MENU_USER_DATA = [
    {
        id: "01",
        label: "Dashboard",
        icon: LuLayoutDashboard,
        path: "/user/dashboard",
    },
    {
        id: "02",
        label: "My Tasks",
        icon: LuClipboardCheck,
        path: "/user/tasks",
    },
    {
        id: "03",
        label: "My Projects",
        icon: LuFolderKanban,
        path: "/user/projects",
    },
    {
        id: "04",
        label: "My Teammates",
        icon: LuUsers,
        path: "/user/teammates",
    },
    {
        id: "05",
        label: "Messaging",
        icon: LuMessageSquare,
        path: "/user/messaging",
    },
    {
        id: "06",
        label: "Team Hub",
        icon: LuActivity,
        path: "/user/team-hub",
    },
    {
        id: "07",
        label: "My Polls",
        icon: LuListTodo,
        path: "/user/polls",
    },
    {
        id: "07",
        label: "Holidays",
        icon: LuUmbrella,
        path: "/user/holidays",
    },
    {
        id: "08",
        label: "My Timesheets",
        icon: LuClock,
        path: "/user/timesheet",
    },
    {
        id: "09",
        label: "Calendar",
        icon: LuCalendar,
        path: "/user/calendar"
    },
    {
        id: "10",
        label: "Team Meetings",
        icon: LuVideo,
        path: "/user/team-meetings",
    },
    {
        id: "11",
        label: "File Manager",
        icon: LuFolderClosed,
        path: "/user/files"
    },
    {
        id: "12",
        label: "Insights",
        icon: LuChartNoAxesCombined,
        path: "/user/insights"
    },
    {
        id: "13",
        label: "Settings",
        icon: LuCircleUser,
        path: "/user/profile-settings"
    },
    {
        id: "14",
        label: "Logout",
        icon: LuLogOut,
        path: "logout",
    },
];

export const PRIORITY_DATA = [
    { label: "Low", value: "Low" },
    { label: "Medium", value: "Medium" },
    { label: "High", value: "High" }
]

export const STATUS_DATA = [
    { label: "Pending", value: "Pending" },
    { label: "In Progress", value: "In Progress" },
    { label: "Completed", value: "Completed" }
]

export const EXPENSE_CATEGORY_DATA = [
    { label: "Food", value: "Food" },
    { label: "Travel", value: "Travel" },
    { label: "Office", value: "Office" },
    { label: "Software", value: "Software" },
    { label: "Hosting", value: "Hosting" },
    { label: "Marketing", value: "Marketing" },
    { label: "Salary", value: "Salary" },
    { label: "Equipment", value: "Equipment" },
    { label: "Utilities", value: "Utilities" },
    { label: "Miscellaneous", value: "Miscellaneous" }
];

export const SPLIT_TYPE_DATA = [
    { label: "Equal", value: "Equal" },
    { label: "Percentage", value: "Percentage" },
    { label: "Exact Amount", value: "Exact Amount" }
];