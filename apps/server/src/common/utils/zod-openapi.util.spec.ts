import { z } from 'zod';
import { zodToOpenApi } from './zod-openapi.util.js';

describe('zodToOpenApi', () => {
  it('对象 schema 转换为 OpenAPI JSON Schema', () => {
    const schema = z.object({
      email: z.email(),
      age: z.number().int().min(1),
    });
    const result = zodToOpenApi(schema);
    expect(result.type).toBe('object');
    const properties = result.properties as Record<string, Record<string, unknown>>;
    expect(properties.email.type).toBe('string');
    expect(properties.age.type).toBe('integer');
  });
});
