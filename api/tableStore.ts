import { TableClient, type TableEntityResult } from '@azure/data-tables';
import { DefaultAzureCredential } from '@azure/identity';
import { type PlayerProfile } from '../shared/account.ts';
import { ConflictError, type PlayerRecord, type PlayerStore } from './players.ts';

interface EntityData { profile: string; deleted: boolean }
type Entity = TableEntityResult<EntityData>;

function status(error: unknown): number | undefined {
  if (error && typeof error === 'object' && 'statusCode' in error && typeof error.statusCode === 'number') return error.statusCode;
}

function decode(entity: Entity): PlayerRecord {
  if (!entity.rowKey || !entity.etag) throw new Error('Stored player is missing concurrency metadata.');
  return {
    key: entity.rowKey,
    profile: JSON.parse(entity.profile) as PlayerProfile,
    deleted: entity.deleted,
    etag: entity.etag,
  };
}

export class TablePlayerStore implements PlayerStore {
  private client: TableClient;

  constructor(endpoint: string, table: string) {
    this.client = new TableClient(endpoint, table, new DefaultAzureCredential());
  }

  async get(key: string): Promise<PlayerRecord | undefined> {
    try {
      return decode(await this.client.getEntity<EntityData>('players', key));
    } catch (error) {
      if (status(error) === 404) return undefined;
      throw error;
    }
  }

  async write(record: Omit<PlayerRecord, 'etag'>, etag?: string): Promise<void> {
    const entity = {
      partitionKey: 'players', rowKey: record.key,
      profile: JSON.stringify(record.profile), deleted: record.deleted,
    };
    try {
      if (etag) await this.client.updateEntity(entity, 'Replace', { etag });
      else await this.client.createEntity(entity);
    } catch (error) {
      if (status(error) === 409 || status(error) === 412) throw new ConflictError('Concurrent account update.');
      throw error;
    }
  }

  async list(): Promise<PlayerRecord[]> {
    const players: PlayerRecord[] = [];
    for await (const entity of this.client.listEntities<EntityData>({ queryOptions: { filter: "PartitionKey eq 'players'" } })) {
      players.push(decode(entity));
    }
    return players;
  }
}
