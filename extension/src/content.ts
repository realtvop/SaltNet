import { mountReader } from "./reader";

/** Set by `extension/build.ts`. */
declare const __SALTNET_ORIGIN__: string;

mountReader(__SALTNET_ORIGIN__, "on click");
