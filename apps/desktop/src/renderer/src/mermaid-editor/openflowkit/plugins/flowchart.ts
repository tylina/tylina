import { parseMermaid } from '../flowchart-parser';
import type { DiagramPlugin } from '../types';

export const FLOWCHART_PLUGIN: DiagramPlugin = {
  id: 'flowchart',
  displayName: 'Flowchart',
  parseMermaid: (input) => parseMermaid(input),
};

