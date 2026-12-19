import { type StorageResolver } from "./persistence.ts";
import { type ReadMultiplexViewOptions, type ReadMultiplexViewResult } from "./schemas.ts";
export type { ReadMultiplexViewOptions, ReadMultiplexViewResult } from "./schemas.ts";
type View = ReadMultiplexViewResult;
export declare function readMultiplexView(source: StorageResolver, options: ReadMultiplexViewOptions): Promise<View>;
//# sourceMappingURL=read-plane.d.ts.map