import { SyncModel } from '../models/sync.model.js';

export class SyncService {
  static async getDelta(params: { userId: number; cursor?: unknown; limit?: unknown }) {
    const cursor = params.cursor === undefined ? '0' : params.cursor;
    if (typeof cursor !== 'string' || !/^(0|[1-9]\d{0,19})$/.test(cursor) || BigInt(cursor) > 18446744073709551615n) {
      throw Object.assign(new Error('cursor must be an unsigned decimal string'), { statusCode: 400 });
    }
    const limit = params.limit === undefined ? 100 : Number(params.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 200 ||
      (params.limit !== undefined && (typeof params.limit !== 'string' || !/^\d+$/.test(params.limit)))) {
      throw Object.assign(new Error('limit must be an integer between 1 and 200'), { statusCode: 400 });
    }
    return SyncModel.getPage(params.userId, cursor, limit);
  }
}
