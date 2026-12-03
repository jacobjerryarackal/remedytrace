import {
  computeIdfMap,
  computeTfIdfCosine,
  computeWeightedSetJaccard,
  extractTextFeatures,
  normalizeText,
} from '../src/core/incident-intelligence';

describe('incident text normalization and feature extraction', () => {
  it('normalizes casing, punctuation, URLs, and whitespace while keeping technical identifiers', () => {
    expect(normalizeText('  See https://status.example.com/123   HikariPool-1   failed!  ')).toBe(
      'See HikariPool-1 failed!',
    );

    const features = extractTextFeatures(
      'POST /v1/checkout/confirm threw HikariPool-1 NullPointerException (HTTP 503, SQLSTATE_08006)!',
    );

    expect(features.lexicalTokens).toContain('hikaripool-1');
    expect(features.lexicalTokens).toContain('hikaripool');
    expect(features.lexicalTokens).toContain('nullpointerexception');
    expect(features.technicalTerms).toContain('hikaripool-1');
    expect(features.technicalTerms).toContain('nullpointerexception');
    expect(features.technicalTerms).toContain('sqlstate_08006');
    expect(features.technicalTerms).toContain('503');
    expect(features.symptoms).toContain('db-connection-pool');
  });

  it('filters stop words and generic incident vocabulary from evidence tokens', () => {
    const features = extractTextFeatures(
      'The critical production error issue problem failed for multiple users in system service.',
    );

    expect(features.lexicalTokens).toEqual([]);
    expect(features.technicalTerms).toEqual([]);
    expect(features.symptoms).toEqual([]);
  });

  it('returns empty features and zero similarity for empty or null text', () => {
    const empty = extractTextFeatures('');
    const missing = extractTextFeatures(null);

    expect(empty.lexicalTokens).toEqual([]);
    expect(missing.technicalTerms).toEqual([]);

    const idf = computeIdfMap([['hikari'], ['redis']]);
    expect(computeTfIdfCosine([], ['hikari'], idf).score).toBe(0);
    expect(computeTfIdfCosine([], [], idf).score).toBe(0);
    expect(computeWeightedSetJaccard([], []).score).toBe(0);
  });
});
