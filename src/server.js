import "dotenv/config";
import app from "./app.js";
import { connectDb } from "./config/db.js";

const PORT = process.env.PORT || 3000;

connectDb()
  .then(() => {
    console.log("MongoDB connected");
    app.listen(PORT, () =>
      console.log(`HMS Medico running on http://localhost:${PORT}`),
    );
  })
  .catch((err) => {
    console.log("DB connection failed:", err.message);
    process.exit(1);
  });
