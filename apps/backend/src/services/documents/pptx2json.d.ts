/**
 * Types for `pptx2json` 0.0.10.
 *
 * The package exports a CLASS (not a function) with `buffer2json` / `toJson`.
 * Both return a map of OOXML part path -> parsed XML, not a `{ slides }`
 * object. The previous declaration claimed a callable that returned slides,
 * which is why the PPTX path failed at runtime while typechecking was green.
 */
declare module "pptx2json" {
  class PPTX2Json {
    constructor(options?: Record<string, unknown>);
    toJson(filePath: string): Promise<Record<string, unknown>>;
    buffer2json(buffer: Buffer): Promise<Record<string, unknown>>;
    jszip2json(jszip: unknown): Promise<Record<string, unknown>>;
  }
  export = PPTX2Json;
}
