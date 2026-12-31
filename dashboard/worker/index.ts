import { checkAccess } from "./access.ts";
import { createApp } from "./app.ts";

export default createApp(checkAccess);
