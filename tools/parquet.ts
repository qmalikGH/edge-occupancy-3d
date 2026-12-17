/** Writes the tables of src/data/tables.ts as Parquet, with the schema defined there. */
import { parquetWriteBuffer } from 'hyparquet-writer';
import { DATA_VERSION, SCHEMA, type ColumnSpec, type TableName } from '../src/data/tables.ts';

const PARQUET_TYPE: Record<ColumnSpec['type'], { type: 'BYTE_ARRAY' | 'INT32' | 'BOOLEAN'; converted_type?: 'UTF8' | 'DATE' }> = {
  string: { type: 'BYTE_ARRAY', converted_type: 'UTF8' },
  int: { type: 'INT32' },
  bool: { type: 'BOOLEAN' },
  date: { type: 'INT32', converted_type: 'DATE' },
};

export function tableToParquet(name: TableName, rows: object[], metadata: Record<string, string>): ArrayBuffer {
  const spec: ColumnSpec[] = SCHEMA[name];
  const columnData = spec.map((c) => ({
    name: c.name,
    data: rows.map((r) => {
      const v = (r as Record<string, unknown>)[c.name];
      if (v === undefined || (v === null && !c.nullable)) throw new Error(`${name}.${c.name}: missing value`);
      return c.type === 'date' && typeof v === 'string' ? new Date(`${v}T00:00:00Z`) : v;
    }),
  }));
  const schema = [
    { name: 'root', num_children: spec.length },
    ...spec.map((c) => ({ name: c.name, ...PARQUET_TYPE[c.type], repetition_type: c.nullable ? ('OPTIONAL' as const) : ('REQUIRED' as const) })),
  ];
  return parquetWriteBuffer({
    columnData,
    schema,
    kvMetadata: Object.entries(metadata).map(([key, value]) => ({ key, value })),
    createdBy: 'edge-occupancy-3d tools/generate.ts',
  });
}

/** Key-value metadata written into every file by tools/generate.ts. */
export function fileMetadata(seed: number): Record<string, string> {
  return { synthetic: 'true', version: String(DATA_VERSION), seed: String(seed) };
}
