import express from "express";
import { rejectCrossSiteApiRequests, registerExportRoutes } from "./exportRoutes";

const app = express();
app.use("/api", rejectCrossSiteApiRequests);
app.use(express.json({ limit: "25mb" }));
registerExportRoutes(app);

const port = Number(process.env.PORT ?? 4317);
app.listen(port, "127.0.0.1", () => {
  console.log(`KDP editor service listening on http://127.0.0.1:${port}`);
});