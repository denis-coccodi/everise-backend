import {z} from 'zod';
import {responseSchema} from '../../api';

// The fights wtfdig covers: which FFLogs encounter is which fight, the
// wtfdig commit read, and wtfdig's licence, which its data keeps.
const StrategyIndexResponse = responseSchema(
  'StrategyIndexResponse',
  z.strictObject({
    source: z.string(),
    commit: z.string(),
    license: z.string(),
    // FFLogs encounter id → wtfdig's fight key.
    encounters: z.record(z.string(), z.string()),
  }),
);

// One fight's strategies, in wtfdig's own shapes (the frontend's
// fight-strategy.model.ts describes them): kept as wtfdig has them.
const StrategyFightResponse = responseSchema(
  'StrategyFightResponse',
  z.strictObject({
    key: z.string(),
    patch: z.string(),
    title: z.string(),
    strategies: z.array(z.record(z.string(), z.unknown())),
  }),
);

export {StrategyFightResponse, StrategyIndexResponse};
