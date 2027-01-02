import type { ArcDiagramApi } from "../../extension.ts";
import { documentDiagram } from "../json/extension.ts";

export default (arc: ArcDiagramApi): void => arc.registerDiagram(documentDiagram("yaml"));
