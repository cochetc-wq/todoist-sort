import { render } from "preact";
import { App } from "./app";
import "./style.css";

// iOS Safari applies :active (the pressed look of buttons) on touch only if the page listens to touchstart.
document.addEventListener("touchstart", () => {}, { passive: true });

render(<App />, document.getElementById("app")!);
