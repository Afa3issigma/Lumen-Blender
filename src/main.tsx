import { createRoot } from "react-dom/client";
import { ModelerApp } from "./modeler/App";
import "./styles.css";

createRoot(document.getElementById("root")!).render(<ModelerApp />);
