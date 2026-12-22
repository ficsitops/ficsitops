import type { LegacyHighs } from 'highs';

export type LinearProgram = {
  columns: readonly { max: number | null; terms: readonly (readonly [row: number, coefficient: number])[] }[];
  rows: readonly { min: number | null; max: number | null }[];
};
export type LinearSolution = { status: 'optimal'; values: readonly number[]; objective: number } | { status: string };
export type LinearSolver = (program: LinearProgram, objective: readonly number[]) => LinearSolution;

const PRECISION = { primal_feasibility_tolerance: 1e-9, dual_feasibility_tolerance: 1e-9 } as const;

const term = (coefficient: number, column: number) =>
  `${coefficient < 0 ? '-' : '+'} ${Math.abs(coefficient)} x${column}`;

export function highsSolver(highs: Pick<LegacyHighs, 'solve'>): LinearSolver {
  return (program, objective) => {
    const rows = program.rows.map((): string[] => []);
    program.columns.forEach((column, index) => {
      for (const [row, coefficient] of column.terms) if (coefficient) rows[row].push(term(coefficient, index));
    });
    const constraints: string[] = [];
    program.rows.forEach(({ min, max }, row) => {
      if (!rows[row].length) rows[row].push('0 x0');
      const body = rows[row].join(' ');
      if (min !== null) constraints.push(`l${row}: ${body} >= ${min}`);
      if (max !== null) constraints.push(`u${row}: ${body} <= ${max}`);
    });
    const goal = objective.flatMap((coefficient, index) => (coefficient ? [term(coefficient, index)] : []));
    const bounds = program.columns.flatMap(({ max }, index) => (max === null ? [] : [`0 <= x${index} <= ${max}`]));
    const result = highs.solve(
      ['Minimize', `obj: ${goal.join(' ') || '0 x0'}`, 'Subject To', ...constraints, 'Bounds', ...bounds, 'End'].join(
        '\n',
      ),
      PRECISION,
    );
    if (result.Status !== 'Optimal') return { status: result.Status };
    const columns = result.Columns as Record<string, { Primal?: number } | undefined>;
    const values = program.columns.map((_, index) => Math.max(0, columns[`x${index}`]?.Primal ?? 0));
    return {
      status: 'optimal',
      values,
      objective: values.reduce((sum, value, index) => sum + value * objective[index], 0),
    };
  };
}
