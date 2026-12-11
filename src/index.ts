import "dotenv/config";
import express from "express";
import prisma from "./lib/prisma";
import authRoutes from "./routes/auth";
import myRoutes from "./routes/my";
import { authenticate, requireAdmin, AuthRequest } from "./middleware/auth";
import serviceRequestRoutes from "./routes/serviceRequest";
import employeeRoutes from "./routes/employee";
import clientRoutes from "./routes/client";
import multer from "multer";
import { Request, Response, NextFunction } from "express";
import { generateRecurringTasks } from "./lib/recurring";
import cors from "cors";
const app = express();
const PORT = 4000;
app.use(cors({
  origin: "http://localhost:5173",
  methods: ["GET", "POST", "PATCH", "PUT", "DELETE"],
  allowedHeaders: ["Content-Type", "Authorization"],
}));
app.use(express.json());
app.use("/api/auth", authRoutes);
app.use("/api/employees", employeeRoutes);
app.use("/api/service-requests", serviceRequestRoutes);
app.use("/api/clients", clientRoutes);
app.use("/api/my", myRoutes);
app.get("/", (req, res) => {
  res.json({ message: "DH Associates API is running" });
});

app.get("/health", async (req, res) => {
  const userCount = await prisma.user.count();
  res.json({ status: "ok", users: userCount });
});

app.get("/api/me", authenticate, (req: AuthRequest, res) => {
  res.json({ message: "You are authenticated", user: req.user });
});

app.get("/api/admin-only", authenticate, requireAdmin, (req: AuthRequest, res) => {
  res.json({ message: "Welcome, admin" });
});

app.use((req, res) => {
  res.status(404).json({ error: "Route not found" });
});

app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    const message = err.code === "LIMIT_FILE_SIZE" ? "File is too large (max 5 MB)" : err.message;
    return res.status(400).json({ error: message });
  }
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON in request body" });
  }
  if (err.status && err.status < 500) {
    return res.status(err.status).json({ error: err.message });
  }
  console.error("Unhandled error:", err);
  return res.status(500).json({ error: "Something went wrong" });
});
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  generateRecurringTasks().catch((e) => console.error("Recurring job failed:", e));
  setInterval(() => {
    generateRecurringTasks().catch((e) => console.error("Recurring job failed:", e));
  }, 60 * 60 * 1000);
});