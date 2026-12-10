const { Router } = require("express") as typeof import("express");

const { authenticate } = require("../middleware/auth") as typeof import("../middleware/auth");
const { getMe } = require("../controllers/auth.controller") as typeof import("../controllers/auth.controller");

const authRoutes = Router();

authRoutes.get("/me", authenticate, getMe);

export { authRoutes };
export default authRoutes;
