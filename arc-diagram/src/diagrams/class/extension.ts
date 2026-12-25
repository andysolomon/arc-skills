import type { ArcDiagramApi } from "../../extension.ts";
import { flowDiagram } from "../flowchart/extension.ts";
import { normalizeClassModel } from "./normalize.ts";

export default (arc: ArcDiagramApi): void => arc.registerDiagram(flowDiagram("class", ["classDiagram"], normalizeClassModel));
