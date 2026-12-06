import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import type {
  DiscoveredFile,
  SlopIssue,
  SlopScoreBreakdown,
} from '@anti-slop/shared';
import {
  loadExtensionAiModules,
  type ExtensionFinding,
  type ExtensionSkillAnalysisResult,
  type ExtensionSkillManager,
  type ExtensionSkillResult,
} from './extension-loader';
import {
  configureCliVscodeRuntime,
  createCliExtensionContext,
} from './vscode-adapter';

export const DEFAULT_AI_MAX_HOTSPOTS = 5;
export const HOTSPOT_SLOP_INDEX_THRESHOLD = 20;

export interface AiSkillFinding extends ExtensionFinding {
  readonly file: string;
  readonly skillName: string;
  readonly skillCategory: string;
}

export interface AiHotspotFileReport {
  readonly file: string;
  readonly localIssueCount: number;
  readonly overallScore: number;
  readonly results: readonly ExtensionSkillResult[];
  readonly findings: readonly AiSkillFinding[];
}

export interface AiScanError {
  readonly file: string;
  readonly error: string;
}

export interface AiScanReport {
  readonly consented: boolean;
  readonly model: string;
  readonly mode: 'unified' | 'skills' | 'category';
  readonly selectedSkills: readonly string[];
  readonly hotspotFiles: readonly string[];
  readonly analyzedFiles: readonly AiHotspotFileReport[];
  readonly findings: readonly AiSkillFinding[];
  readonly errors: readonly AiScanError[];
  readonly durationMs: number;
}

export interface RunAiHotspotAnalysisOptions {
  readonly consent?: boolean;
  readonly discoveredFiles: readonly DiscoveredFile[];
  readonly localIssues: readonly SlopIssue[];
  readonly localScore: SlopScoreBreakdown;
  readonly skills?: readonly string[];
  readonly category?: string;
  readonly model?: string;
  readonly apiKey?: string;
  readonly maxFiles?: number;
  readonly pacingMs?: number;
  readonly logger?: (message: string) => void;
}

export function requireAiConsent(consent?: boolean): void {
  if (consent !== true) {
    throw new Error(
      'AI analysis requires explicit consent before sending source code to Google Gemini (pass --ai-consent or aiConsent: true).'
    );
  }
}

function normalizePath(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

export interface SelectedHotspot {
  readonly file: DiscoveredFile;
  readonly localIssueCount: number;
}

/**
 * Select hotspot files from existing local deterministic AST results, mirroring the
 * VS Code extension's hotspot threshold (`localIssues.length > 0 || slopIndex >= 20`).
 */
export function selectAiHotspots(
  discoveredFiles: readonly DiscoveredFile[],
  localIssues: readonly SlopIssue[],
  localScore: SlopScoreBreakdown,
  maxFiles: number = DEFAULT_AI_MAX_HOTSPOTS
): SelectedHotspot[] {
  const limit =
    typeof maxFiles === 'number' && Number.isFinite(maxFiles) && maxFiles > 0
      ? Math.floor(maxFiles)
      : DEFAULT_AI_MAX_HOTSPOTS;

  const statsByFile = new Map<string, { issues: number; errors: number }>();
  for (const issue of localIssues) {
    const rel = normalizePath(issue.location.file);
    const curr = statsByFile.get(rel) ?? { issues: 0, errors: 0 };
    curr.issues += 1;
    if (issue.severity === 'error') {
      curr.errors += 1;
    }
    statsByFile.set(rel, curr);
  }

  const withIssues: Array<SelectedHotspot & { errorCount: number }> = [];
  for (const file of discoveredFiles) {
    const rel = normalizePath(file.relativePath);
    const st = statsByFile.get(rel);
    if (st && st.issues > 0) {
      withIssues.push({
        file,
        localIssueCount: st.issues,
        errorCount: st.errors,
      });
    }
  }

  withIssues.sort((a, b) => {
    if (b.errorCount !== a.errorCount) return b.errorCount - a.errorCount;
    if (b.localIssueCount !== a.localIssueCount) {
      return b.localIssueCount - a.localIssueCount;
    }
    return a.file.relativePath.localeCompare(b.file.relativePath);
  });

  if (withIssues.length > 0) {
    return withIssues
      .slice(0, limit)
      .map(({ file, localIssueCount }) => ({ file, localIssueCount }));
  }

  // Match extension workspace triage threshold (`slopIndex >= 20`) when aggregate complexity/clones
  // triggered high Slop Index without per-file AST findings.
  if (localScore.slopIndex >= HOTSPOT_SLOP_INDEX_THRESHOLD && discoveredFiles.length > 0) {
    return [...discoveredFiles]
      .sort((a, b) => b.sizeBytes - a.sizeBytes)
      .slice(0, limit)
      .map((file) => ({ file, localIssueCount: 0 }));
  }

  return [];
}

function resolveSkillSelection(
  skillManager: ExtensionSkillManager,
  requestedSkills?: readonly string[],
  requestedCategory?: string
): {
  mode: 'unified' | 'skills' | 'category';
  resolvedNames: string[];
  category?: string;
} {
  const available = skillManager.getAvailableSkills();

  if (requestedCategory && requestedCategory.trim().length > 0) {
    const target = requestedCategory.trim();
    const categories = skillManager.getCategories();
    const matchedCat = categories.find(
      (c) => c.toLowerCase() === target.toLowerCase()
    );
    if (!matchedCat) {
      throw new Error(
        `Unknown AI skill category "${target}". Available categories: ${categories.join(', ')}`
      );
    }
    const inCategory = available
      .filter((s) => s.category === matchedCat)
      .map((s) => s.name);
    return {
      mode: 'category',
      resolvedNames: inCategory,
      category: matchedCat,
    };
  }

  const trimmed = (requestedSkills ?? [])
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (
    trimmed.length === 0 ||
    (trimmed.length === 1 && trimmed[0].toLowerCase() === 'unified')
  ) {
    return {
      mode: 'unified',
      resolvedNames: ['Unified AI Slop Detector'],
    };
  }

  if (trimmed.some((s) => s.toLowerCase() === 'all')) {
    return {
      mode: 'skills',
      resolvedNames: available
        .filter((s) => s.name !== 'Unified AI Slop Detector')
        .map((s) => s.name),
    };
  }

  const resolvedNames: string[] = [];
  const seen = new Set<string>();
  for (const token of trimmed) {
    const lower = token.toLowerCase();
    const exact = available.find((s) => s.name.toLowerCase() === lower);
    const byCategory = available.find((s) => s.category.toLowerCase() === lower);
    const bySubstring = available.filter((s) =>
      s.name.toLowerCase().includes(lower)
    );
    const match =
      exact ??
      byCategory ??
      (bySubstring.length === 1 ? bySubstring[0] : undefined);

    if (!match) {
      throw new Error(
        `Unknown AI skill "${token}". Available skills: ${available.map((s) => s.name).join(', ')}`
      );
    }
    if (!seen.has(match.name)) {
      seen.add(match.name);
      resolvedNames.push(match.name);
    }
  }

  return {
    mode: 'skills',
    resolvedNames,
  };
}

/**
 * Run optional consent-gated Gemini AI analysis on hotspot files identified by local scan,
 * reusing the compiled VS Code extension's GeminiService, SkillManager, models, and 7 skills.
 */
export async function runAiHotspotAnalysis(
  options: RunAiHotspotAnalysisOptions
): Promise<AiScanReport> {
  requireAiConsent(options.consent);

  const start = performance.now();
  const { geminiClient, skills } = loadExtensionAiModules();

  configureCliVscodeRuntime({
    geminiApiKey: options.apiKey,
    model: options.model,
    logger: options.logger,
  });

  const context = createCliExtensionContext();
  const geminiService = geminiClient.GeminiService.getInstance(context);
  const initialized = await geminiService.ensureInitialized();
  if (!initialized) {
    throw new Error(
      'Gemini API key is not configured. Set GEMINI_API_KEY or GOOGLE_API_KEY (or pass aiApiKey) before running --ai.'
    );
  }

  const { key } = await geminiService.getApiKey();
  const activeModel = geminiService.getActiveModelName();
  const skillManager = new skills.SkillManager(key || '', activeModel, geminiService);
  const selection = resolveSkillSelection(
    skillManager,
    options.skills,
    options.category
  );

  const hotspots = selectAiHotspots(
    options.discoveredFiles,
    options.localIssues,
    options.localScore,
    options.maxFiles
  );

  const analyzedFiles: AiHotspotFileReport[] = [];
  const allFindings: AiSkillFinding[] = [];
  const errors: AiScanError[] = [];

  for (let i = 0; i < hotspots.length; i++) {
    const hotspot = hotspots[i];
    const relPath = hotspot.file.relativePath;

    let code: string;
    try {
      code = fs.readFileSync(hotspot.file.absolutePath, 'utf-8');
    } catch (err) {
      errors.push({
        file: relPath,
        error: err instanceof Error ? err.message : String(err),
      });
      continue;
    }

    try {
      let skillAnalysis: ExtensionSkillAnalysisResult;
      if (selection.mode === 'unified') {
        skillAnalysis = await skillManager.analyzeUnified(
          code,
          relPath,
          options.logger
        );
      } else if (selection.mode === 'category' && selection.category) {
        skillAnalysis = await skillManager.analyzeByCategory(
          selection.category,
          code,
          relPath
        );
      } else {
        skillAnalysis = await skillManager.analyzeWithAllSkills(
          code,
          relPath,
          selection.resolvedNames
        );
      }

      const fileFindings: AiSkillFinding[] = [];
      for (const sr of skillAnalysis.results) {
        for (const f of sr.findings) {
          const annotated: AiSkillFinding = {
            ...f,
            file: relPath,
            skillName: sr.skillName,
            skillCategory: sr.category,
          };
          fileFindings.push(annotated);
          allFindings.push(annotated);
        }
      }

      analyzedFiles.push({
        file: relPath,
        localIssueCount: hotspot.localIssueCount,
        overallScore: skillAnalysis.overallScore,
        results: skillAnalysis.results,
        findings: fileFindings,
      });

      if (options.pacingMs && options.pacingMs > 0 && i < hotspots.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, options.pacingMs));
      }
    } catch (err) {
      errors.push({
        file: relPath,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return {
    consented: true,
    model: activeModel,
    mode: selection.mode,
    selectedSkills: selection.resolvedNames,
    hotspotFiles: hotspots.map((h) => h.file.relativePath),
    analyzedFiles,
    findings: allFindings,
    errors,
    durationMs: Math.round(performance.now() - start),
  };
}
