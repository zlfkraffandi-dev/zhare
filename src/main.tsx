import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { AirDropBanner } from "./components/AirDropBanner";
import "./index.css";

const isBanner = window.location.hash === "#banner";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {isBanner ? <AirDropBanner /> : <App />}
  </React.StrictMode>
);
