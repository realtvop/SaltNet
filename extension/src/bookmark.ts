import { mountReader } from "./reader";

// Loaded by the bookmark from the SaltNet site it was copied from, which is also where to send to.
mountReader(new URL((document.currentScript as HTMLScriptElement).src).origin, "now");
