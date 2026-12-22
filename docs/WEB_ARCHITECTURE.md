# Web architecture

Status: proposed foundation. Verify pinned versions, browser behavior and licenses before adopting dependencies.

Tapewright uses Astro, TypeScript, local fonts, static delivery, and Playwright with accessibility checks. Carry forward the static delivery, local fonts and browser verification. Use **React, strict TypeScript, and Vite** for the planner. Its editable graph, inputs, inspector, schedule and progress share session state. Keep any future marketing pages lightweight and keep planner code out of their initial bundles. [Vite templates](https://vite.dev/guide/)

| Boundary              | First implementation choice                                                                                                                                                                                                                                                       |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web workspace         | React with semantic controls, CSS custom properties and graphite/orange design tokens. Load heavy views on demand. Add accessible primitives as controls need them.                                                                                                               |
| Solver and scheduling | Pure TypeScript interfaces and mathematical tests. Run expensive solving in a worker. Add an LP library after checking startup cost, numerical tolerances, license and browser compatibility.                                                                                     |
| Graph                 | Evaluate React Flow against small and late-game synthetic solutions. Aggregate by operation, use stable IDs and cache dependency adjacency. Isolate the layout adapter and run layout away from rendering. Benchmark ELK and review its distribution obligations before adoption. |
| State                 | Separate editable plan, solver results and view state. Start with minimal state and narrow subscriptions. Adopt a separate store if measured interaction needs justify it.                                                                                                        |
| Storage               | Use versioned IndexedDB for plans and construction progress when save support lands. Provide a validated file export and handle quota failures and missing dataset versions.                                                                                                      |
| Verification          | TypeScript strict checks, lint, unit testing, Playwright and keyboard/accessibility checks. Pin Node and dependencies in the foundation and verify clean local and CI installs.                                                                                                   |

[React Flow layout examples](https://reactflow.dev/examples/layout/auto-layout) · [ELK license metadata](https://github.com/kieler/elkjs/blob/master/package.json) · [Web Workers](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers) · [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API)

## Interaction performance

- Keep input, pan, zoom and trace responsive while solve and layout jobs run. Associate jobs with request revisions so stale results cannot overwrite newer edits. Hold the current view until an updated result is ready.
- Trace or filter without relayout or a fresh solve. Test a small chain and an aggregated graph with hundreds of operations, shared inputs, external supply, a feedback edge and long labels.
- Measure cold load, solve time, layout time and p95 interaction latency on a documented browser and device. Record bundle sizes, graph overlap and keyboard task completion. Set performance budgets after the baseline and reuse the scenario for regression checks.
- Use orange for focus and highlighted flow, pair semantic colors with labels, honor reduced-motion preferences, and keep rates and units legible. The inspector and tables should answer what goes in, where it goes next and what needs building.
