import { zodToJsonSchema } from 'zod-to-json-schema';
import { z } from 'zod';
import * as fs from 'fs';
import * as path from 'path';

// Load schemas from the file
// I will simulate importing from the route files. Since I can't run the actual file,
// I will redefine the schemas here to test the serialization logic
const stockTransferSchema = z.object({
  company_id: z.string().uuid(),
  item_id: z.string().uuid(),
  from_warehouse_id: z.string().uuid(),
  to_warehouse_id: z.string().uuid(),
  batch_number: z.string().optional(),
  quantity: z.string().regex(/^\d+(\.\d{1,4})?$/),
  reason: z.string().max(255).optional(),
});

const transferResponseSchema = z.object({
  message: z.string(),
  from_stock_balance: z.object({ id: z.string().uuid() }),
  to_stock_balance: z.object({ id: z.string().uuid() }),
  from_ledger_entry: z.object({ id: z.string().uuid() }),
  to_ledger_entry: z.object({ id: z.string().uuid() }),
});

try {
  const jsonSchema = zodToJsonSchema(stockTransferSchema, {
    target: 'jsonSchema7', // Explicit target
  });
  console.log('Stock Transfer Schema serialized successfully');

  const responseJsonSchema = zodToJsonSchema(transferResponseSchema, {
    target: 'jsonSchema7',
  });
  console.log('Transfer Response Schema serialized successfully');

  // Verify if it is compatible
  // If no error, we have a valid schema
} catch (e) {
  console.error('Serialization failed:', e);
}
