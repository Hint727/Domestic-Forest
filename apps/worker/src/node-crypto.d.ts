// The Worker enables nodejs_compat. Keep the narrow MD5 surface typed without
// introducing Node globals into the WebWorker TypeScript environment.
declare module "node:crypto" {
  export function createHash(algorithm: "md5"): {
    update(data: Uint8Array): void;
    digest(encoding: "hex"): string;
  };
}
