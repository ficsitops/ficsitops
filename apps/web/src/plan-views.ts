import { Cable, Factory, Lightbulb, ListChecks, Mountain, Rows3, Workflow } from 'lucide-react';
import type { KeptFactory } from './factory-groups';
import type { NodeKind } from './plan-graph';

export const kindLabel: Record<NodeKind, string> = {
  resource: 'Resource',
  supply: 'Supply',
  recipe: 'Recipe',
  target: 'Target',
  surplus: 'Needs an outlet',
  power: 'Power plant',
};
export const noFactories: readonly KeptFactory[] = [];
export const views = {
  graph: 'Graph',
  belts: 'Belts',
  floor: 'Factory floor',
  build: 'Build list',
  resources: 'Resources',
  flows: 'Flow table',
  advice: 'Advice',
} as const;
export const imageViews = [
  { key: 'graph', selector: '.graph' },
  { key: 'floor', selector: '.floor' },
  { key: 'belts', selector: '.belts-view' },
] as const;
export const viewIcons = {
  graph: Workflow,
  belts: Cable,
  floor: Factory,
  build: ListChecks,
  resources: Mountain,
  flows: Rows3,
  advice: Lightbulb,
};
