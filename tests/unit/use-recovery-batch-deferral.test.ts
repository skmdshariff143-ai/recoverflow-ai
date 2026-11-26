// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

vi.mock('@recoverflow/core/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@recoverflow/core/client')>();
  return { ...actual, evaluateCohortPolicies: vi.fn(actual.evaluateCohortPolicies) };
});

import * as core from '@recoverflow/core/client';
import { useRecoveryBatch } from '../../apps/web/src/hooks/useRecoveryBatch';

const evaluate = vi.mocked(core.evaluateCohortPolicies);
const noStamp = (r: unknown) => ({ ...(r as object), timestamp: undefined });

describe('useRecoveryBatch evaluation report deferral', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: false, json: async () => ({}) })));
    evaluate.mockClear();
  });

  it('does not evaluate cohort policies until the Evaluation Lab is opened', () => {
    const { result } = renderHook(() => useRecoveryBatch());
    expect(evaluate).not.toHaveBeenCalled();
    expect(result.current.devReport).toBeNull();
    expect(result.current.heldoutReport).toBeNull();
  });

  it('computes both reports once on opening the lab, equal to direct calls, and keeps them after leaving', () => {
    const { result } = renderHook(() => useRecoveryBatch());
    act(() => result.current.setActiveTab('evaluation_lab'));
    expect(evaluate).toHaveBeenCalledTimes(2);

    const dev = core.loadDevelopmentBenchmark();
    const stress = core.loadAdversarialStressFixture();
    const actual = evaluate.getMockImplementation() ?? core.evaluateCohortPolicies;
    expect(noStamp(result.current.devReport)).toEqual(noStamp(actual(dev.payments, dev.outcomesMap, { budget: 40 })));
    expect(noStamp(result.current.heldoutReport)).toEqual(noStamp(actual(stress.payments, stress.outcomesMap, { budget: 40 })));

    evaluate.mockClear();
    act(() => result.current.setActiveTab('dashboard'));
    expect(result.current.devReport).not.toBeNull();
    expect(evaluate).not.toHaveBeenCalled();
  });
});
