import type { ArcDiagramApi } from "../../extension.ts";
import { flowDiagram } from "../flowchart/extension.ts";
import { normalizeStateModel } from "./normalize.ts";

/** Mermaid reports `stateDiagram` and `stateDiagram-v2` sources both as `stateDiagram`. */
export default (arc: ArcDiagramApi): void => arc.registerDiagram(flowDiagram("state", ["stateDiagram", "state"], normalizeStateModel));
