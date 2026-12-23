import type { FastifyInstance } from 'fastify';
import {
  CreateDimensionSchema,
  ImportMatrixSchema,
  UpdateMatrixCellSchema,
  UpdateThresholdSchema,
  ok,
} from '@aidemo/shared';
import type { MatrixService } from '../services/matrix.service.js';

export function registerMatrixRoutes(app: FastifyInstance, matrixService: MatrixService): void {
  app.get('/api/smart-route/matrix', async () => ok(matrixService.getOverview()));

  const cellHandler = async (req: { body: unknown }) => {
    const parsed = UpdateMatrixCellSchema.parse(req.body);
    return ok(await matrixService.updateCell(parsed.modelName, parsed.capability, parsed.score));
  };
  app.put('/api/smart-route/matrix/cell', cellHandler);
  app.post('/api/smart-route/matrix/cell', cellHandler);

  app.post('/api/smart-route/matrix/dimensions', async (req, reply) => {
    const parsed = CreateDimensionSchema.parse(req.body);
    const created = await matrixService.createDimension(parsed);
    reply.code(201);
    return ok(created, 201);
  });

  app.delete('/api/smart-route/matrix/dimensions/:code', async (req) => {
    const { code } = req.params as { code: string };
    return ok(await matrixService.deleteDimension(code));
  });

  app.post('/api/smart-route/matrix/import', async (req) => {
    const parsed = ImportMatrixSchema.parse(req.body);
    return ok(await matrixService.batchImport(parsed.entries));
  });

  app.get('/api/smart-route/matrix/export', async () => ok(matrixService.exportData()));

  app.get('/api/smart-route/matrix/threshold', async () => ok(matrixService.getThreshold()));

  const thresholdHandler = async (req: { body: unknown }) => {
    const parsed = UpdateThresholdSchema.parse(req.body);
    return ok(await matrixService.updateThreshold(parsed));
  };
  app.put('/api/smart-route/matrix/threshold', thresholdHandler);
  app.post('/api/smart-route/matrix/threshold', thresholdHandler);

  app.post('/api/smart-route/matrix/refresh', async () => ok(await matrixService.refreshCache()));
}
