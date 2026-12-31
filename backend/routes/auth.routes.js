const express = require("express");
const { registerUser, loginUser, getUserProfile, updateUserProfile, changePassword, forgotPassword, logoutUser, verification, verifyOTP, getTeamByCode } = require("../controllers/auth.controller.js");
const { protect } = require("../middlewares/auth.middleware.js");
const { createRateLimiter } = require("../middlewares/rateLimit.middleware.js");
const upload = require("../middlewares/upload.middleware.js");
const imagekit = require("../config/imagekit.js");

const router = express.Router();
const authLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 30,
    message: "Too many authentication attempts. Please wait a few minutes and try again.",
});

//* auth routes
router.post("/register", authLimiter, registerUser);
router.post("/verify", verification);
router.post("/login", authLimiter, loginUser);
router.get("/profile", protect, getUserProfile);
router.put("/profile", protect, updateUserProfile);
router.post("/logout", protect, logoutUser)
router.post("/forgot-password", authLimiter, forgotPassword)
router.post("/verify-otp/:email", authLimiter, verifyOTP)
router.post("/change-password/:email", authLimiter, changePassword)
router.get("/team/:teamCode", getTeamByCode);  //* get team name by team code


router.post(
    "/upload-image",
    upload.single("image"),
    async (req, res) => {

        try {

            if (!req.file) {
                return res.status(400).json({
                    message: "No file uploaded"
                });
            }

            //* upload image to imagekit
            const response = await imagekit.upload({
                file: req.file.buffer.toString("base64"),
                fileName:
                    `${Date.now()}-${req.file.originalname}`,
                folder: "/collab-flow"
            });

            return res.status(200).json({
                imageUrl: response.url
            });

        } catch (error) {

            console.log(error);

            return res.status(500).json({
                message: "Image upload failed",
                error: error.message
            });
        }
    }

);



//* works only on localhost not production ready
// router.post("/upload-image", upload.single("image"), (req, res) => {  //* upload the image and get the uploaded image link
//     if (!req.file) {
//         return res.status(400).json({
//             message: "No file uploaded"
//         });
//     }

//     const imageUrl = `${req.protocol}://${req.get("host")}/uploads/${req.file.filename}`;
//     res.status(200).json({ imageUrl });
// })

module.exports = router;