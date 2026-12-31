import { createRoot } from "react-dom/client";
import App from "./App";
import "./app.css";

const dark = window.matchMedia("(prefers-color-scheme: dark)");
const applyTheme = () => document.documentElement.classList.toggle("dark", dark.matches);
dark.addEventListener("change", applyTheme);
applyTheme();

createRoot(document.getElementById("root")!).render(<App />);
