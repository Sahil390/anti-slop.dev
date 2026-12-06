import * as vscode from 'vscode';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { GeminiService, cleanApiKey } from './gemini-client';
import { SkillManager, SkillAnalysisResult, SkillResult, Finding } from './skills';
import {
    runLocalAnalysis,
    applyDeterministicFixes,
    LocalSlopIssue,
    LocalAnalysisOutput
} from './local-rules';
import { AntiSlopCodeActionProvider } from './code-actions';
import {
    renderFileDetailsHtml,
    renderSkillDetailsHtml,
    renderWorkspaceReportHtml
} from './webview-templates';
import {
    ResultsTreeProvider,
    PipelinesTreeProvider,
    PipelineItem,
    TreeAnalysisResult
} from './tree-provider';
import {
    configureManualSyncToken,
    getConfiguredDashboardUrl,
    resolveDashboardBearerToken,
    showSupabaseAuthStatus,
    signInWithSupabaseInteractive,
    signOutSupabaseExtension
} from './supabase-auth';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function readGitValue(cwd: string | undefined, args: string[]): string | undefined {
    if (!cwd) return undefined;
    try {
        const out = execFileSync('git', args, {
            cwd,
            encoding: 'utf-8',
            stdio: ['ignore', 'pipe', 'ignore']
        }).trim();
        return out || undefined;
    } catch {
        return undefined;
    }
}

function parseRepoSlug(remoteUrl: string | undefined): string | undefined {
    if (!remoteUrl) return undefined;
    const trimmed = remoteUrl.trim().replace(/\.git$/i, '');
    const sshMatch = trimmed.match(/^[^@]+@[^:]+:(.+)$/);
    if (sshMatch?.[1]) return sshMatch[1];
    try {
        const parsed = new URL(trimmed);
        return parsed.pathname.replace(/^\/+/, '') || undefined;
    } catch {
        return undefined;
    }
}

function computeGradeFromSlopIndex(slopIndex: number): 'A' | 'B' | 'C' | 'D' | 'F' {
    if (slopIndex <= 10) return 'A';
    if (slopIndex <= 25) return 'B';
    if (slopIndex <= 45) return 'C';
    if (slopIndex <= 70) return 'D';
    return 'F';
}

interface AnalysisResult {
    file: string;
    filePath?: string;
    score: number;
    patterns: string[];
    suggestions: string[];
    timestamp: Date;
    findings?: Finding[];
}

interface ExtendedAnalysisResult extends AnalysisResult {
    skillResults?: SkillAnalysisResult;
    localIssues?: LocalSlopIssue[];
    localAnalysis?: LocalAnalysisOutput;
}

class VerifiedRefactorProvider implements vscode.TextDocumentContentProvider {
    private contents = new Map<string, string>();
    private _onDidChange = new vscode.EventEmitter<vscode.Uri>();
    readonly onDidChange = this._onDidChange.event;

    setContent(uri: vscode.Uri, content: string): void {
        this.contents.set(uri.toString(), content);
        this._onDidChange.fire(uri);
    }

    provideTextDocumentContent(uri: vscode.Uri): string {
        return this.contents.get(uri.toString()) ?? '';
    }
}

export class AntiSlopAnalyzer {
    private geminiService: GeminiService;
    private skillManager: SkillManager;
    private results: Map<string, ExtendedAnalysisResult> = new Map();
    private pipelines: PipelineItem[] = [];
    private outputChannel: vscode.OutputChannel;
    private diagnosticCollection: vscode.DiagnosticCollection;
    private activeDetailsPanel: vscode.WebviewPanel | undefined;
    private activeDetailsFilePath: string | undefined;
    private activeReportPanel: vscode.WebviewPanel | undefined;
    public resultsTreeProvider: ResultsTreeProvider;
    public pipelinesTreeProvider: PipelinesTreeProvider;
    public refactorContentProvider: VerifiedRefactorProvider;

    constructor(private context: vscode.ExtensionContext) {
        this.outputChannel = vscode.window.createOutputChannel('Anti-Slop');
        this.diagnosticCollection = vscode.languages.createDiagnosticCollection('anti-slop');
        this.context.subscriptions.push(this.diagnosticCollection);

        this.geminiService = GeminiService.getInstance(context);
        this.skillManager = new SkillManager('', this.geminiService.getActiveModelName(), this.geminiService);

        this.resultsTreeProvider = new ResultsTreeProvider();
        this.pipelinesTreeProvider = new PipelinesTreeProvider();
        this.refactorContentProvider = new VerifiedRefactorProvider();

        this.loadPipelines();
    }

    getLocalIssuesForUri(uri: vscode.Uri): LocalSlopIssue[] {
        return this.results.get(uri.fsPath)?.localIssues ?? [];
    }

    /**
     * Verify or prompt for Gemini API Key (with Free Tier guidance).
     */
    async ensureApiKey(): Promise<boolean> {
        const { key } = await this.geminiService.getApiKey();
        if (key) {
            this.skillManager.updateApiKey(key);
            this.skillManager.setGeminiService(this.geminiService);
            return true;
        }

        const choice = await vscode.window.showWarningMessage(
            'Anti-Slop requires a Gemini API key. You can get a free key instantly from Google AI Studio.',
            'Enter API Key',
            'Get Free Key (Google AI Studio)',
            'Scan Locally (AST Only)'
        );

        if (choice === 'Get Free Key (Google AI Studio)') {
            await GeminiService.openAiStudioForFreeKey();
            // Prompt right away after opening browser
            await this.configureApiKey();
            const checked = await this.geminiService.getApiKey();
            return !!checked.key;
        } else if (choice === 'Enter API Key') {
            await this.configureApiKey();
            const checked = await this.geminiService.getApiKey();
            return !!checked.key;
        }

        return false;
    }

    /**
     * Interactive API Key setup menu.
     */
    async configureApiKey(): Promise<void> {
        const current = await this.geminiService.getApiKey();
        const statusText = current.key
            ? `(Configured via ${current.source})`
            : '(Not configured)';

        const selection = await vscode.window.showQuickPick([
            {
                label: '$(key) Enter Gemini API Key',
                description: statusText,
                detail: 'Paste your key from Google AI Studio (Free tier supported)'
            },
            {
                label: '$(globe) Get Free Gemini API Key',
                description: 'https://aistudio.google.com/app/apikey',
                detail: 'Open Google AI Studio in browser to generate a free API key'
            },
            {
                label: '$(beaker) Test Current API Key',
                description: `Model: ${this.geminiService.getActiveModelName()}`,
                detail: 'Send a test ping to Google Gemini to verify connection & quota'
            },
            {
                label: '$(trash) Clear Saved API Key',
                description: 'Remove stored key from VS Code secure vault',
                detail: 'Delete the saved credential'
            }
        ], {
            placeHolder: 'Anti-Slop: Gemini API Key Management'
        });

        if (!selection) return;

        if (selection.label.includes('Enter Gemini API Key')) {
            const inputKey = await vscode.window.showInputBox({
                prompt: 'Enter your Gemini API key from Google AI Studio',
                password: true,
                ignoreFocusOut: true,
                placeHolder: 'AIzaSy...'
            });

            if (inputKey && inputKey.trim().length > 0) {
                const cleaned = cleanApiKey(inputKey);
                // Validate before saving
                await vscode.window.withProgress({
                    location: vscode.ProgressLocation.Notification,
                    title: 'Validating Gemini API key...',
                    cancellable: false
                }, async () => {
                    const validation = await this.geminiService.validateApiKey(cleaned);
                    if (validation.valid) {
                        await this.geminiService.storeApiKey(cleaned);
                        this.skillManager.updateApiKey(cleaned);
                        this.skillManager.setGeminiService(this.geminiService);
                        vscode.window.showInformationMessage(
                            `✅ Gemini Free Key saved & validated! Model: ${this.geminiService.getActiveModelName()}`
                        );
                    } else {
                        const proceed = await vscode.window.showErrorMessage(
                            `Validation warning: ${validation.error || 'Failed to connect'}. Save anyway?`,
                            'Save Anyway',
                            'Cancel'
                        );
                        if (proceed === 'Save Anyway') {
                            await this.geminiService.storeApiKey(cleaned);
                            this.skillManager.updateApiKey(cleaned);
                            this.skillManager.setGeminiService(this.geminiService);
                            vscode.window.showInformationMessage('API key saved.');
                        }
                    }
                });
            }
        } else if (selection.label.includes('Get Free Gemini API Key')) {
            await GeminiService.openAiStudioForFreeKey();
            vscode.window.showInformationMessage(
                'Opening Google AI Studio... Once you generate your key, click "Anti-Slop: Configure Gemini API Key" to paste it.'
            );
        } else if (selection.label.includes('Test Current API Key')) {
            await this.testApiKey();
        } else if (selection.label.includes('Clear Saved API Key')) {
            await this.geminiService.clearApiKey();
            vscode.window.showInformationMessage('Gemini API key has been cleared.');
        }
    }

    /**
     * Send a lightweight verification ping to Gemini API.
     */
    async testApiKey(): Promise<void> {
        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Testing Gemini API connection...',
            cancellable: false
        }, async () => {
            const result = await this.geminiService.validateApiKey();
            const model = this.geminiService.getActiveModelName();
            if (result.valid) {
                vscode.window.showInformationMessage(
                    `✅ Gemini API Key is active & ready! Using model: ${model} (Free Tier compatible).`
                );
            } else {
                vscode.window.showErrorMessage(
                    `❌ Gemini API connection failed: ${result.error || 'Unknown error'}. Check your key or free tier quota.`
                );
            }
        });
    }

    /**
     * Clear all current diagnostics and analysis results.
     */
    clearResults(): void {
        this.results.clear();
        this.diagnosticCollection.clear();
        this.resultsTreeProvider.refresh(this.convertToTreeResults());
        vscode.window.showInformationMessage('Anti-Slop results and diagnostics cleared.');
    }

    /**
     * Main analysis method for a single file.
     * Runs deterministic SWC AST analysis + Slop Index first, then optional targeted Gemini scan.
     */
    async analyzeFile(
        fileUri: vscode.Uri,
        forceUnified: boolean = true,
        localOnly: boolean = false,
        options?: { skipAutoSync?: boolean; silentSync?: boolean }
    ): Promise<void> {
        const scanStartedAt = Date.now();
        const document = await vscode.workspace.openTextDocument(fileUri);
        const code = document.getText();
        const fileName = path.basename(fileUri.fsPath);
        const config = vscode.workspace.getConfiguration('antiSlop');
        const enableLocal = config.get<boolean>('enableLocalHeuristics', true);
        const useUnified = forceUnified || config.get<boolean>('useUnifiedScan', true);

        // 1. Run zero-cost deterministic SWC AST engine immediately
        let localAnalysis: LocalAnalysisOutput | undefined;
        let localIssues: LocalSlopIssue[] = [];
        if (enableLocal || localOnly) {
            localAnalysis = runLocalAnalysis(code, fileName, fileUri.fsPath);
            localIssues = localAnalysis.issues;
        }

        const hasKey = localOnly ? false : await this.ensureApiKey();

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: `Anti-Slop: Analyzing ${fileName}...`,
            cancellable: false
        }, async (progress) => {
            try {
                let aiFindings: Finding[] = [];
                const deterministicScore = localAnalysis
                    ? localAnalysis.score.slopIndex / 100
                    : 0;
                let overallScore = deterministicScore;
                let patterns: string[] = localIssues.map(i => `[${i.ruleId}] ${i.message}`);
                let suggestions: string[] = localIssues.map(i => i.remediationSuggestion);
                let skillResult: SkillAnalysisResult | undefined;

                if (hasKey && !localOnly) {
                    try {
                        if (useUnified) {
                            progress.report({ message: 'Running Gemini targeted audit...' });
                            skillResult = await this.skillManager.analyzeUnified(code, fileName, (msg) => {
                                progress.report({ message: msg });
                            });
                            aiFindings = skillResult.results.flatMap(r => r.findings);
                            // Blend deterministic Slop Index (70%) with semantic signal (30%) so AST metrics stay primary
                            overallScore = Number(
                                Math.min(1, deterministicScore * 0.7 + skillResult.overallScore * 0.3).toFixed(2)
                            );
                            patterns = [...patterns, ...aiFindings.map(f => f.pattern)];
                            suggestions = [...suggestions, ...aiFindings.map(f => f.suggestion)];
                        } else {
                            progress.report({ message: 'Querying Gemini model...' });
                            const prompt = `Analyze this code for "vibe-coded" patterns - characteristics of AI-generated code that may lack human engineering judgment:

File: ${fileName}

Code:
\`\`\`
${code}
\`\`\`

Identify:
1. Over-generic variable/function names
2. Excessive comments that restate obvious code
3. Overly defensive programming (unnecessary null checks everywhere)
4. Cookie-cutter patterns without project context
5. Silent error handling or swallowed exceptions

Respond in JSON format:
{
  "score": <0-1, confidence this is vibe-coded>,
  "patterns": [<list of detected patterns>],
  "suggestions": [<actionable improvements>]
}`;
                            const response = await this.geminiService.generateWithRetry(prompt);
                            let jsonText = response;
                            const match = response.match(/```(?:json)?\s*(\{[\s\S]*\})\s*```/);
                            if (match) {
                                jsonText = match[1];
                            }
                            const parsed = JSON.parse(jsonText);
                            overallScore = parsed.score || 0;
                            patterns = parsed.patterns || [];
                            suggestions = parsed.suggestions || [];
                            aiFindings = patterns.map(p => ({
                                severity: 'medium',
                                pattern: p,
                                description: p,
                                suggestion: suggestions[0] || 'Refactor code to conform to engineering best practices.'
                            }));
                        }
                    } catch (aiErr: any) {
                        const aiMsg = aiErr?.message || String(aiErr);
                        vscode.window.showWarningMessage(
                            `Gemini AI rate limit reached. Displaying local static analysis results for ${fileName}.`
                        );
                        this.outputChannel.appendLine(`AI scan throttled: ${aiMsg}. Using local heuristics.`);
                    }
                }

                // If AI was skipped or failed, preserve deterministic Slop Index and local suggestions
                if (!hasKey || aiFindings.length === 0) {
                    overallScore = localAnalysis
                        ? localAnalysis.score.slopIndex / 100
                        : Math.min(1.0, localIssues.length * 0.25);
                    if (localIssues.length > 0) {
                        patterns = localIssues.map(i => `[${i.ruleId}] ${i.message}`);
                        suggestions = localIssues.map(i => i.remediationSuggestion);
                    }
                }

                const extendedResult: ExtendedAnalysisResult = {
                    file: fileName,
                    filePath: fileUri.fsPath,
                    score: overallScore,
                    patterns,
                    suggestions,
                    timestamp: new Date(),
                    findings: aiFindings,
                    skillResults: skillResult,
                    localIssues,
                    localAnalysis
                };

                this.results.set(fileUri.fsPath, extendedResult);

                // Update in-editor diagnostics and sidebar
                this.updateDiagnostics(fileUri, aiFindings, localIssues);
                this.resultsTreeProvider.refresh(this.convertToTreeResults());

                const threshold = config.get<number>('analysisThreshold') || 0.7;
                const pct = (overallScore * 100).toFixed(0);

                if (overallScore >= threshold) {
                    vscode.window.showWarningMessage(
                        `⚠️ ${fileName} flagged with Slop Index: ${pct}% (${aiFindings.length + localIssues.length} issues)`,
                        'Show Details',
                        'Show Report'
                    ).then(sel => {
                        if (sel === 'Show Details') {
                            this.showResultDetails(extendedResult);
                        } else if (sel === 'Show Report') {
                            this.showReport();
                        }
                    });
                } else {
                    vscode.window.showInformationMessage(
                        `✅ ${fileName} scan complete. Slop Index: ${pct}% (${aiFindings.length + localIssues.length} issues found)`,
                        'Show Details',
                        'Show Report'
                    ).then(sel => {
                        if (sel === 'Show Details') {
                            this.showResultDetails(extendedResult);
                        } else if (sel === 'Show Report') {
                            this.showReport();
                        }
                    });
                }

                if (!options?.skipAutoSync && !options?.silentSync) {
                    this.showResultDetails(extendedResult);
                }

                if (!options?.skipAutoSync) {
                    await this.autoSyncIfAuthenticated({
                        targetResults: [extendedResult],
                        durationMs: Date.now() - scanStartedAt,
                        silent: Boolean(options?.silentSync)
                    });
                }
            } catch (err: any) {
                const msg = err?.message || String(err);
                this.outputChannel.appendLine(`Error analyzing ${fileName}: ${msg}`);
                vscode.window.showErrorMessage(`Anti-Slop analysis failed: ${msg}`);
            }
        });
    }

    /**
     * Analyze with all individual skills sequentially.
     */
    async analyzeFileWithSkills(fileUri: vscode.Uri, selectedSkills?: string[]): Promise<void> {
        const hasKey = await this.ensureApiKey();
        if (!hasKey) return;

        const scanStartedAt = Date.now();
        const document = await vscode.workspace.openTextDocument(fileUri);
        const code = document.getText();
        const fileName = path.basename(fileUri.fsPath);

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: `Anti-Slop: Multi-Skill Analysis for ${fileName}...`,
            cancellable: false
        }, async (progress) => {
            try {
                const skillResult = await this.skillManager.analyzeWithAllSkills(
                    code,
                    fileName,
                    selectedSkills,
                    (skillName, idx, total) => {
                        progress.report({ message: `Running skill ${idx}/${total}: ${skillName}...` });
                    }
                );

                const findings = skillResult.results.flatMap(r => r.findings);
                const extendedResult: ExtendedAnalysisResult = {
                    file: fileName,
                    filePath: fileUri.fsPath,
                    score: skillResult.overallScore,
                    patterns: findings.map(f => f.pattern),
                    suggestions: findings.map(f => f.suggestion),
                    timestamp: skillResult.timestamp,
                    findings,
                    skillResults: skillResult
                };

                this.results.set(fileUri.fsPath, extendedResult);
                this.updateDiagnostics(fileUri, findings, []);
                this.resultsTreeProvider.refresh(this.convertToTreeResults());
                this.showSkillResultDetails(skillResult, fileUri.fsPath);

                vscode.window.showInformationMessage(
                    `Multi-skill analysis complete for ${fileName}. Score: ${(skillResult.overallScore * 100).toFixed(0)}%`,
                    'Show Details'
                ).then(sel => {
                    if (sel === 'Show Details') {
                        this.showSkillResultDetails(skillResult, fileUri.fsPath);
                    }
                });

                await this.autoSyncIfAuthenticated({
                    targetResults: [extendedResult],
                    durationMs: Date.now() - scanStartedAt
                });
            } catch (err: any) {
                vscode.window.showErrorMessage(`Multi-skill analysis error: ${err?.message || err}`);
            }
        });
    }

    async analyzeByCategory(fileUri: vscode.Uri): Promise<void> {
        const hasKey = await this.ensureApiKey();
        if (!hasKey) return;

        const categories = this.skillManager.getCategories();
        const category = await vscode.window.showQuickPick(categories, {
            placeHolder: 'Select analysis category'
        });

        if (!category) return;

        const document = await vscode.workspace.openTextDocument(fileUri);
        const code = document.getText();
        const fileName = path.basename(fileUri.fsPath);

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: `Analyzing ${fileName} for ${category}...`,
            cancellable: false
        }, async () => {
            try {
                const skillResult = await this.skillManager.analyzeByCategory(category, code, fileName);
                this.showSkillResultDetails(skillResult);
            } catch (error: any) {
                vscode.window.showErrorMessage(`Category analysis failed: ${error?.message || error}`);
            }
        });
    }

    async selectAndAnalyzeWithSkills(fileUri: vscode.Uri): Promise<void> {
        const skills = this.skillManager.getAvailableSkills();
        const selected = await vscode.window.showQuickPick(
            skills.map(s => ({
                label: s.name,
                description: s.category,
                detail: s.description,
                picked: s.name === 'Unified AI Slop Detector'
            })),
            {
                placeHolder: 'Select skills to run (Unified recommended for Free Tier)',
                canPickMany: true
            }
        );

        if (!selected || selected.length === 0) return;

        const selectedNames = selected.map(s => s.label);
        await this.analyzeFileWithSkills(fileUri, selectedNames);
    }

    async listSkills(): Promise<void> {
        const skills = this.skillManager.getAvailableSkills();
        await vscode.window.showQuickPick(
            skills.map(s => ({
                label: s.name,
                description: `[${s.category}]`,
                detail: s.description
            })),
            {
                placeHolder: 'Available Anti-Slop Detection Skills'
            }
        );
    }

    /**
     * Scan workspace deterministically first (0 API calls), then optionally run Gemini
     * ONLY on files flagged with AST hotspots or high complexity.
     */
    async analyzeWorkspace(): Promise<void> {
        const workspaceStartedAt = Date.now();
        const config = vscode.workspace.getConfiguration('antiSlop');
        const configuredExcludes = config.get<string[]>('excludePatterns') || [];
        const excludePatterns = Array.from(
            new Set([
                ...configuredExcludes,
                '**/node_modules/**',
                '**/dist/**',
                '**/build/**',
                '**/.next/**',
                '**/.turbo/**',
                '**/.vercel/**',
                '**/.git/**'
            ])
        );
        const pacingMs = config.get<number>('freeTierRateLimitPacingMs', 4000);

        const files = await vscode.workspace.findFiles(
            '**/*.{ts,js,tsx,jsx,py,java,cpp,c,go,rs}',
            `{${excludePatterns.join(',')}}`,
            1500
        );

        if (files.length === 0) {
            vscode.window.showInformationMessage('No source files found to analyze.');
            return;
        }

        // Stage 1: Instant deterministic local AST triage across all workspace files
        const hotspots: vscode.Uri[] = [];
        await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: `Anti-Slop: Scanning ${files.length} workspace file(s)...`,
                cancellable: false
            },
            async (progress) => {
                for (let idx = 0; idx < files.length; idx++) {
                    const file = files[idx];
                    try {
                        const doc = await vscode.workspace.openTextDocument(file);
                        const code = doc.getText();
                        if (code.length > 512_000) continue;
                        const fileName = path.basename(file.fsPath);
                        const localAnalysis = runLocalAnalysis(code, fileName, file.fsPath);
                        const score = localAnalysis.score.slopIndex / 100;
                        const localIssues = localAnalysis.issues;

                        const extendedResult: ExtendedAnalysisResult = {
                            file: fileName,
                            filePath: file.fsPath,
                            score,
                            patterns: localIssues.map(i => `[${i.ruleId}] ${i.message}`),
                            suggestions: localIssues.map(i => i.remediationSuggestion),
                            timestamp: new Date(),
                            findings: [],
                            localIssues,
                            localAnalysis
                        };
                        this.results.set(file.fsPath, extendedResult);
                        this.updateDiagnostics(file, [], localIssues);

                        if (localIssues.length > 0 || localAnalysis.score.slopIndex >= 20) {
                            hotspots.push(file);
                        }
                    } catch (err: any) {
                        this.outputChannel.appendLine(`Local AST skip ${file.fsPath}: ${err?.message || err}`);
                    }
                    if (idx % 20 === 0) {
                        progress.report({
                            message: `${idx + 1}/${files.length}`,
                            increment: (20 / files.length) * 100
                        });
                    }
                }
            }
        );
        this.resultsTreeProvider.refresh(this.convertToTreeResults());

        const { key } = await this.geminiService.getApiKey();
        if (!key || hotspots.length === 0) {
            this.showReport();
            await this.autoSyncIfAuthenticated({
                durationMs: Date.now() - workspaceStartedAt
            });
            vscode.window.showInformationMessage(
                `Local AST scan complete for ${files.length} file(s): ${hotspots.length} hotspot file(s) found (0 API calls).`,
                'Show Report'
            ).then(sel => {
                if (sel === 'Show Report') this.showReport();
            });
            return;
        }

        const proceed = await vscode.window.showInformationMessage(
            `Local AST scan finished ${files.length} files and isolated ${hotspots.length} hotspot(s). Run targeted Gemini audit on those ${hotspots.length} hotspot(s) only?`,
            'Audit Hotspots with Gemini',
            'Keep Local AST Results Only'
        );

        if (proceed !== 'Audit Hotspots with Gemini') {
            this.showReport();
            await this.autoSyncIfAuthenticated({
                durationMs: Date.now() - workspaceStartedAt
            });
            return;
        }

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: `Auditing ${hotspots.length} hotspot(s)...`,
            cancellable: true
        }, async (progress, token) => {
            let analyzed = 0;
            for (let i = 0; i < hotspots.length; i++) {
                if (token.isCancellationRequested) {
                    vscode.window.showWarningMessage('Hotspot AI audit canceled.');
                    break;
                }

                const file = hotspots[i];
                progress.report({
                    increment: (100 / hotspots.length),
                    message: `${i + 1}/${hotspots.length}: ${path.basename(file.fsPath)}`
                });

                try {
                    await this.analyzeFile(file, true, false, { skipAutoSync: true });
                    analyzed++;
                } catch (error: any) {
                    this.outputChannel.appendLine(`Skipped ${file.fsPath}: ${error?.message || error}`);
                }

                if (i < hotspots.length - 1) {
                    await new Promise(resolve => setTimeout(resolve, pacingMs));
                }
            }

            this.showReport();
            await this.autoSyncIfAuthenticated({
                durationMs: Date.now() - workspaceStartedAt
            });

            vscode.window.showInformationMessage(
                `Workspace audit complete! Scanned ${files.length} locally, AI-audited ${analyzed}/${hotspots.length} hotspot(s).`,
                'Show Report'
            ).then(sel => {
                if (sel === 'Show Report') {
                    this.showReport();
                }
            });
        });
    }

    /**
     * Apply all deterministic AST fixes in the active document with zero AI calls.
     */
    async fixDeterministic(fileUri: vscode.Uri, options?: { skipSync?: boolean }): Promise<number> {
        const document = await vscode.workspace.openTextDocument(fileUri);
        const code = document.getText();
        const fileName = path.basename(fileUri.fsPath);
        const analysis = runLocalAnalysis(code, fileName, fileUri.fsPath);
        const { updatedSource, appliedCount } = applyDeterministicFixes(code, analysis.issues);

        if (appliedCount === 0 || updatedSource === code) {
            if (!options?.skipSync) {
                vscode.window.showInformationMessage(`No deterministic auto-fixes available in ${fileName}.`);
            }
            return 0;
        }

        const edit = new vscode.WorkspaceEdit();
        const fullRange = new vscode.Range(
            document.positionAt(0),
            document.positionAt(code.length)
        );
        edit.replace(fileUri, fullRange, updatedSource);
        await vscode.workspace.applyEdit(edit);
        await document.save();

        if (!options?.skipSync) {
            vscode.window.showInformationMessage(
                `✅ Applied ${appliedCount} deterministic fix(es) in ${fileName} (0 AI calls).`
            );
        }
        await this.analyzeFile(fileUri, true, true, { skipAutoSync: options?.skipSync, silentSync: true });
        this.refreshOpenPanels(fileUri.fsPath);
        return appliedCount;
    }

    async fixSingleIssue(fileUri: vscode.Uri, issueId: string): Promise<void> {
        const document = await vscode.workspace.openTextDocument(fileUri);
        const code = document.getText();
        const fileName = path.basename(fileUri.fsPath);
        const cachedIssue = this.results.get(fileUri.fsPath)?.localIssues?.find((i) => i.id === issueId);
        const freshAnalysis = runLocalAnalysis(code, fileName, fileUri.fsPath);
        const target =
            freshAnalysis.issues.find((i) => i.id === issueId && i.fix) ??
            (cachedIssue
                ? freshAnalysis.issues.find(
                    (i) => i.ruleId === cachedIssue.ruleId && i.line === cachedIssue.line && i.fix
                )
                : undefined);

        if (!target?.fix) {
            vscode.window.showInformationMessage('No deterministic edit found for this issue (try AI Fix instead).');
            return;
        }

        const edit = new vscode.WorkspaceEdit();
        edit.replace(
            fileUri,
            new vscode.Range(
                document.positionAt(target.fix.start),
                document.positionAt(target.fix.end)
            ),
            target.fix.replacement
        );
        await vscode.workspace.applyEdit(edit);
        await document.save();

        vscode.window.showInformationMessage(`✅ Fixed [${target.ruleId}] in ${fileName}.`);
        await this.analyzeFile(fileUri, true, true, { silentSync: true });
        this.refreshOpenPanels(fileUri.fsPath);
    }

    async fixWorkspaceAll(): Promise<void> {
        const startedAt = Date.now();
        const fixableFiles = Array.from(this.results.values()).filter((r) =>
            Boolean(r.filePath && r.localIssues?.some((i) => Boolean(i.fix)))
        );

        if (fixableFiles.length === 0) {
            vscode.window.showInformationMessage('No deterministic fixes available across scanned files.');
            return;
        }

        let totalApplied = 0;
        let filesUpdated = 0;
        for (const entry of fixableFiles) {
            if (!entry.filePath) continue;
            const applied = await this.fixDeterministic(vscode.Uri.file(entry.filePath), {
                skipSync: true
            });
            if (applied > 0) {
                totalApplied += applied;
                filesUpdated += 1;
            }
        }

        this.refreshOpenPanels();
        if (totalApplied > 0) {
            await this.autoSyncIfAuthenticated({
                durationMs: Date.now() - startedAt,
                silent: true
            });
            vscode.window.showInformationMessage(
                `✅ Applied ${totalApplied} deterministic fix(es) across ${filesUpdated} file(s) and refreshed report.`
            );
        }
    }

    /**
     * Generate an AI refactor proposal for flagged AST and/or semantic findings,
     * verify it with the deterministic AST engine, preview diff, and allow one-click apply.
     */
    async refactorHotspot(
        fileUri: vscode.Uri,
        specificFinding?: { pattern?: string; line?: number; description?: string }
    ): Promise<void> {
        const hasKey = await this.ensureApiKey();
        if (!hasKey) return;

        const document = await vscode.workspace.openTextDocument(fileUri);
        const code = document.getText();
        const fileName = path.basename(fileUri.fsPath);
        const beforeAnalysis = runLocalAnalysis(code, fileName, fileUri.fsPath);
        const existingResult = this.results.get(fileUri.fsPath);
        const storedAiFindings = existingResult?.findings ?? [];

        const issueItems: string[] = [];
        if (specificFinding?.pattern) {
            issueItems.push(
                `- [Target Finding] Line ${specificFinding.line ?? 1}: ${specificFinding.pattern} -> ${specificFinding.description ?? ''}`
            );
        } else {
            for (const i of beforeAnalysis.issues) {
                issueItems.push(`- [${i.ruleId}] Line ${i.line}: ${i.message} -> ${i.remediationSuggestion}`);
            }
            for (const f of storedAiFindings) {
                const lineText = f.lineRange ? `Line ${f.lineRange.start}` : 'File';
                issueItems.push(`- [${f.severity.toUpperCase()} · ${f.pattern}] ${lineText}: ${f.description} -> ${f.suggestion}`);
            }
        }

        if (issueItems.length === 0) {
            vscode.window.showInformationMessage(
                `${fileName} has Slop Index ${beforeAnalysis.score.slopIndex}/100 and 0 flagged issues — no AI refactor needed.`
            );
            return;
        }

        const issueList = issueItems.join('\n');

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: `Anti-Slop: Generating & verifying refactor for ${fileName}...`,
            cancellable: false
        }, async () => {
            try {
                const prompt = `You are a senior software engineer fixing concrete code quality and static analysis findings.
File: ${fileName}

Findings to resolve (AST Slop Index before: ${beforeAnalysis.score.slopIndex}/100):
${issueList}

Original code:
\`\`\`
${code}
\`\`\`

Return ONLY valid JSON:
{
  "summary": "<short summary of changes>",
  "refactoredCode": "<complete updated file content preserving all existing functionality>"
}`;

                const raw = await this.geminiService.generateWithRetry(prompt, {
                    jsonMode: true,
                });

                let jsonText = raw;
                const match = raw.match(/```(?:json)?\s*(\{[\s\S]*\})\s*```/);
                if (match) jsonText = match[1];
                const parsed = JSON.parse(jsonText);

                if (typeof parsed.refactoredCode !== 'string' || !parsed.refactoredCode.trim()) {
                    throw new Error('Model returned empty refactoredCode.');
                }

                // Closed-loop verification using our deterministic SWC AST engine
                const afterAnalysis = runLocalAnalysis(
                    parsed.refactoredCode,
                    fileName,
                    fileUri.fsPath
                );

                const previewUri = vscode.Uri.parse(
                    `antislop-refactor://${encodeURIComponent(fileName)}?ts=${Date.now()}`
                );
                this.refactorContentProvider.setContent(previewUri, parsed.refactoredCode);

                await vscode.commands.executeCommand(
                    'vscode.diff',
                    fileUri,
                    previewUri,
                    `Anti-Slop Verified Refactor (${beforeAnalysis.score.slopIndex} → ${afterAnalysis.score.slopIndex}): ${fileName}`
                );

                const action = await vscode.window.showInformationMessage(
                    `Verified Refactor: Slop Index ${beforeAnalysis.score.slopIndex} → ${afterAnalysis.score.slopIndex} (${beforeAnalysis.issues.length} → ${afterAnalysis.issues.length} AST issues). ${parsed.summary || ''}`,
                    'Apply Verified Refactor',
                    'Keep Preview Only'
                );

                if (action === 'Apply Verified Refactor') {
                    const latestDoc = await vscode.workspace.openTextDocument(fileUri);
                    const applyEdit = new vscode.WorkspaceEdit();
                    const fullRange = new vscode.Range(
                        latestDoc.positionAt(0),
                        latestDoc.positionAt(latestDoc.getText().length)
                    );
                    applyEdit.replace(fileUri, fullRange, parsed.refactoredCode);
                    await vscode.workspace.applyEdit(applyEdit);
                    await latestDoc.save();

                    vscode.window.showInformationMessage(`✅ Applied verified refactor to ${fileName}.`);
                    await this.analyzeFile(fileUri, true, true, { silentSync: true });
                    this.refreshOpenPanels(fileUri.fsPath);
                }
            } catch (err: any) {
                vscode.window.showErrorMessage(`Verified AI refactor failed: ${err?.message || err}`);
            }
        });
    }

    /**
     * Map issues to VS Code in-editor diagnostics (squiggles & Problems panel).
     */
    private updateDiagnostics(
        fileUri: vscode.Uri,
        findings: Finding[],
        localIssues: LocalSlopIssue[]
    ): void {
        const config = vscode.workspace.getConfiguration('antiSlop');
        if (!config.get<boolean>('enableInlineDiagnostics', true)) {
            return;
        }

        const diagnostics: vscode.Diagnostic[] = [];

        // Local issues
        for (const local of localIssues) {
            const startLine = Math.max(0, local.line - 1);
            const startCol = Math.max(0, local.column - 1);
            const endLine = local.endLine ? Math.max(0, local.endLine - 1) : startLine;
            const endCol = local.endColumn ? Math.max(0, local.endColumn - 1) : startCol + 10;

            const range = new vscode.Range(startLine, startCol, endLine, endCol);
            const severity = local.severity === 'error'
                ? vscode.DiagnosticSeverity.Error
                : local.severity === 'warning'
                ? vscode.DiagnosticSeverity.Warning
                : vscode.DiagnosticSeverity.Information;

            const diag = new vscode.Diagnostic(
                range,
                `[Anti-Slop ${local.ruleId}] ${local.message} — ${local.remediationSuggestion}`,
                severity
            );
            diag.source = 'Anti-Slop';
            diagnostics.push(diag);
        }

        // AI findings
        for (const finding of findings) {
            let range: vscode.Range;
            if (finding.lineRange && finding.lineRange.start > 0) {
                const startLine = finding.lineRange.start - 1;
                const endLine = (finding.lineRange.end || finding.lineRange.start) - 1;
                range = new vscode.Range(startLine, 0, endLine, 999);
            } else {
                range = new vscode.Range(0, 0, 0, 999);
            }

            const severity = finding.severity === 'critical' || finding.severity === 'high'
                ? vscode.DiagnosticSeverity.Error
                : finding.severity === 'medium'
                ? vscode.DiagnosticSeverity.Warning
                : vscode.DiagnosticSeverity.Information;

            const diag = new vscode.Diagnostic(
                range,
                `[Anti-Slop: ${finding.pattern}] ${finding.description}\n💡 ${finding.suggestion}`,
                severity
            );
            diag.source = 'Anti-Slop (Gemini)';
            diagnostics.push(diag);
        }

        this.diagnosticCollection.set(fileUri, diagnostics);
    }

    private convertToTreeResults(): Map<string, TreeAnalysisResult> {
        const treeMap = new Map<string, TreeAnalysisResult>();
        for (const [key, val] of this.results.entries()) {
            treeMap.set(key, {
                file: val.file,
                filePath: val.filePath,
                score: val.score,
                patterns: val.patterns,
                suggestions: val.suggestions,
                timestamp: val.timestamp,
                findings: val.findings
            });
        }
        return treeMap;
    }

    private refreshOpenPanels(updatedFilePath?: string): void {
        if (this.activeReportPanel) {
            this.activeReportPanel.webview.html = renderWorkspaceReportHtml(
                Array.from(this.results.values())
            );
        }
        if (
            this.activeDetailsPanel &&
            this.activeDetailsFilePath &&
            (!updatedFilePath || updatedFilePath === this.activeDetailsFilePath)
        ) {
            const refreshed = this.results.get(this.activeDetailsFilePath);
            if (refreshed) {
                this.activeDetailsPanel.webview.html = renderFileDetailsHtml(refreshed);
            }
        }
    }

    private attachWebviewMessageHandler(panel: vscode.WebviewPanel): void {
        panel.webview.onDidReceiveMessage(async (msg) => {
            if (!msg || !msg.type) return;

            if (msg.type === 'fixWorkspaceAll') {
                await this.fixWorkspaceAll();
                return;
            }
            if (msg.type === 'syncToDashboard') {
                await this.syncToDashboard();
                return;
            }

            if (!msg.filePath) return;
            const uri = vscode.Uri.file(msg.filePath);

            if (msg.type === 'openFile') {
                const line = Math.max(0, (Number(msg.line) || 1) - 1);
                const doc = await vscode.workspace.openTextDocument(uri);
                const editor = await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
                const pos = new vscode.Position(line, 0);
                editor.selection = new vscode.Selection(pos, pos);
                editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
            } else if (msg.type === 'openDetails') {
                const entry = this.results.get(uri.fsPath);
                if (entry) {
                    this.showResultDetails(entry);
                } else {
                    await this.analyzeFile(uri, true, true);
                }
            } else if (msg.type === 'fixDeterministic') {
                await this.fixDeterministic(uri);
            } else if (msg.type === 'fixSingleIssue' && typeof msg.issueId === 'string') {
                await this.fixSingleIssue(uri, msg.issueId);
            } else if (msg.type === 'refactorHotspot') {
                await this.refactorHotspot(uri, msg.finding);
            }
        });
    }

    showResultDetails(result: ExtendedAnalysisResult): void {
        if (this.activeDetailsPanel) {
            this.activeDetailsPanel.title = `AntiSlop Review: ${result.file}`;
            this.activeDetailsFilePath = result.filePath;
            this.activeDetailsPanel.webview.html = renderFileDetailsHtml(result);
            this.activeDetailsPanel.reveal(vscode.ViewColumn.Two, true);
            return;
        }

        const panel = vscode.window.createWebviewPanel(
            'antiSlopDetails',
            `AntiSlop Review: ${result.file}`,
            vscode.ViewColumn.Two,
            { enableScripts: true }
        );
        this.activeDetailsPanel = panel;
        this.activeDetailsFilePath = result.filePath;
        panel.onDidDispose(() => {
            if (this.activeDetailsPanel === panel) {
                this.activeDetailsPanel = undefined;
                this.activeDetailsFilePath = undefined;
            }
        });
        panel.webview.html = renderFileDetailsHtml(result);
        this.attachWebviewMessageHandler(panel);
    }

    showSkillResultDetails(skillResult: SkillAnalysisResult, filePath?: string): void {
        const panel = vscode.window.createWebviewPanel(
            'antiSlopSkillDetails',
            `AntiSlop Audit: ${skillResult.fileName}`,
            vscode.ViewColumn.Two,
            { enableScripts: true }
        );
        panel.webview.html = renderSkillDetailsHtml(skillResult, filePath);
        this.attachWebviewMessageHandler(panel);
    }

    showReport(): void {
        if (this.activeReportPanel) {
            this.activeReportPanel.webview.html = renderWorkspaceReportHtml(
                Array.from(this.results.values())
            );
            this.activeReportPanel.reveal(vscode.ViewColumn.Two, true);
            return;
        }

        const panel = vscode.window.createWebviewPanel(
            'antiSlopReport',
            'AntiSlop Workspace Report',
            vscode.ViewColumn.Two,
            { enableScripts: true }
        );
        this.activeReportPanel = panel;
        panel.onDidDispose(() => {
            if (this.activeReportPanel === panel) {
                this.activeReportPanel = undefined;
            }
        });
        panel.webview.html = renderWorkspaceReportHtml(Array.from(this.results.values()));
        this.attachWebviewMessageHandler(panel);
    }

    async createPipeline(): Promise<void> {
        const name = await vscode.window.showInputBox({
            prompt: 'Pipeline name',
            placeHolder: 'e.g., "Daily Frontend Analysis"'
        });

        if (!name) return;

        const patterns = await vscode.window.showInputBox({
            prompt: 'File patterns (comma-separated)',
            placeHolder: 'e.g., "src/**/*.ts, components/**/*.tsx"'
        });

        if (!patterns) return;

        const pipeline: PipelineItem = {
            id: Date.now().toString(),
            name,
            filePatterns: patterns.split(',').map(p => p.trim()),
            enabled: true
        };

        this.pipelines.push(pipeline);
        this.savePipelines();
        this.pipelinesTreeProvider.refresh(this.pipelines);

        vscode.window.showInformationMessage(`Pipeline "${name}" created!`);
    }

    private loadPipelines(): void {
        const stored = this.context.globalState.get<PipelineItem[]>('pipelines');
        if (stored) {
            this.pipelines = stored;
            this.pipelinesTreeProvider.refresh(this.pipelines);
        }
    }

    private savePipelines(): void {
        this.context.globalState.update('pipelines', this.pipelines);
    }

    async configureDashboardToken(): Promise<string | undefined> {
        return configureManualSyncToken(this.context);
    }

    async signInWithSupabase(): Promise<string | undefined> {
        return signInWithSupabaseInteractive(this.context);
    }

    async showAuthStatus(): Promise<void> {
        await showSupabaseAuthStatus(this.context);
    }

    async signOutSupabase(): Promise<void> {
        await signOutSupabaseExtension(this.context);
    }

    private async autoSyncIfAuthenticated(options?: {
        targetResults?: ExtendedAnalysisResult[];
        durationMs?: number;
        silent?: boolean;
    }): Promise<void> {
        const config = vscode.workspace.getConfiguration('antiSlop');
        if (!config.get<boolean>('autoSyncToDashboard', true)) {
            return;
        }
        const token = await resolveDashboardBearerToken(this.context);
        if (!token) {
            return;
        }
        await this.syncToDashboard({
            targetResults: options?.targetResults,
            durationMs: options?.durationMs,
            silent: options?.silent ?? false,
            tokenOverride: token
        });
    }

    async syncToDashboard(options?: {
        targetResults?: ExtendedAnalysisResult[];
        durationMs?: number;
        silent?: boolean;
        tokenOverride?: string;
    }): Promise<void> {
        const results = options?.targetResults ?? Array.from(this.results.values());
        if (results.length === 0) {
            if (!options?.silent) {
                vscode.window.showWarningMessage(
                    'No Anti-Slop analysis results to sync. Run "Anti-Slop: Analyze Current File" or "Analyze Entire Workspace" first.'
                );
            }
            return;
        }

        let token = options?.tokenOverride ?? (await resolveDashboardBearerToken(this.context));
        if (!token) {
            const action = await vscode.window.showWarningMessage(
                'Sign in with Supabase (or configure a sync token) before syncing results.',
                'Sign In with Supabase',
                'Configure Token'
            );
            if (action === 'Sign In with Supabase') {
                token = (await this.signInWithSupabase()) ?? null;
            } else if (action === 'Configure Token') {
                token = (await this.configureDashboardToken()) ?? null;
            }
            if (!token) {
                return;
            }
        }

        let dashboardUrl: string;
        try {
            dashboardUrl = getConfiguredDashboardUrl();
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            vscode.window.showErrorMessage(msg);
            return;
        }
        const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
        const workspaceRoot = workspaceFolder?.uri.fsPath;
        const gitRoot = readGitValue(workspaceRoot, ['rev-parse', '--show-toplevel']);
        const repoRoot = gitRoot || workspaceRoot;
        const projectName = workspaceFolder?.name || (repoRoot ? path.basename(repoRoot) : 'vscode-workspace');
        const branch = readGitValue(workspaceRoot, ['rev-parse', '--abbrev-ref', 'HEAD']) ?? 'main';
        const commitSha = readGitValue(workspaceRoot, ['rev-parse', '--short', 'HEAD']);
        const repoSlug = parseRepoSlug(readGitValue(workspaceRoot, ['remote', 'get-url', 'origin']));

        const sanitizedResults = results.map((entry) => {
            const rawPath = entry.filePath || entry.file;
            const relPath = repoRoot && path.isAbsolute(rawPath)
                ? (path.relative(repoRoot, rawPath) || path.basename(rawPath)).replace(/\\/g, '/')
                : rawPath.replace(/\\/g, '/');
            const hasSkillResults = Boolean(entry.skillResults?.results?.length);
            return {
                file: entry.file,
                filePath: relPath,
                score: entry.score,
                findings: hasSkillResults ? undefined : entry.findings,
                skillResults: entry.skillResults,
                localIssues: entry.localIssues?.map((issue) => ({
                    ...issue,
                    codeSnippet: issue.codeSnippet?.slice(0, 600)
                })),
                localAnalysis: entry.localAnalysis
                    ? {
                        score: entry.localAnalysis.score,
                        metrics: entry.localAnalysis.metrics,
                        engine: entry.localAnalysis.engine
                    }
                    : undefined
            };
        });

        const avgScore = results.length > 0
            ? Number((results.reduce((sum, r) => sum + (Number.isFinite(r.score) ? r.score : 0), 0) / results.length).toFixed(4))
            : 0;
        const slopIndex = Math.max(0, Math.min(100, Math.round(avgScore * 100)));
        const fixableCount = results.reduce(
            (sum, r) => sum + (r.localAnalysis?.metrics?.fixableIssueCount ?? r.localIssues?.filter((i) => Boolean(i.fix)).length ?? 0),
            0
        );
        const totalLines = results.reduce(
            (sum, r) => sum + (r.localAnalysis?.metrics?.totalLines ?? 0),
            0
        );
        const maxCyclomaticComplexity = results.reduce(
            (max, r) => Math.max(max, r.localAnalysis?.metrics?.maxCyclomaticComplexity ?? 0),
            0
        );

        const prioritized = [...sanitizedResults].sort((a, b) => {
            const aCount = (a.localIssues?.length ?? 0) + (a.findings?.length ?? 0);
            const bCount = (b.localIssues?.length ?? 0) + (b.findings?.length ?? 0);
            return bCount - aCount;
        });

        const buildBody = (entries: typeof sanitizedResults) =>
            JSON.stringify({
                source: 'vscode',
                projectName,
                ...(repoSlug ? { repoSlug } : {}),
                branch,
                commitSha,
                totalFiles: results.length,
                durationMs: options?.durationMs ?? 0,
                vibeScore: avgScore,
                metadata: {
                    format: 'vscode-results',
                    slopIndex,
                    grade: computeGradeFromSlopIndex(slopIndex),
                    fixableCount,
                    totalLines,
                    maxCyclomaticComplexity
                },
                results: entries
            });

        let boundedResults = prioritized;
        let serializedBody = buildBody(boundedResults);
        if (Buffer.byteLength(serializedBody, 'utf8') > 900_000) {
            boundedResults = boundedResults.map((entry) => ({
                ...entry,
                localAnalysis: undefined,
                localIssues: entry.localIssues?.map((issue) => ({
                    ...issue,
                    codeSnippet: undefined
                }))
            }));
            serializedBody = buildBody(boundedResults);
            while (
                Buffer.byteLength(serializedBody, 'utf8') > 900_000 &&
                boundedResults.length > 1
            ) {
                boundedResults = boundedResults.slice(0, Math.floor(boundedResults.length * 0.75));
                serializedBody = buildBody(boundedResults);
            }
        }

        const runUpload = async () => {
            try {
                const response = await fetch(`${dashboardUrl}/api/scans/ingest`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${token}`
                    },
                    body: serializedBody,
                    signal: AbortSignal.timeout(15_000)
                });

                const payload = (await response.json().catch(() => ({}))) as {
                    scanRunId?: string;
                    issueCount?: number;
                    error?: string;
                };

                if (response.status === 401) {
                    const retry = await vscode.window.showErrorMessage(
                        'Dashboard session or sync token was rejected or revoked.',
                        'Sign In with Supabase',
                        'Reconfigure Token'
                    );
                    if (retry === 'Sign In with Supabase') {
                        await this.signInWithSupabase();
                    } else if (retry === 'Reconfigure Token') {
                        await this.configureDashboardToken();
                    }
                    return;
                }

                if (!response.ok || !payload.scanRunId || !UUID_REGEX.test(payload.scanRunId)) {
                    throw new Error(payload.error || `HTTP ${response.status}`);
                }

                const reportUrl = `${dashboardUrl}/dashboard/reports/${payload.scanRunId}`;
                this.outputChannel.appendLine(
                    `[Sync] Pushed ${payload.issueCount ?? 0} finding(s) across ${results.length} file(s) -> ${reportUrl}`
                );

                if (options?.silent) {
                    vscode.window.setStatusBarMessage(
                        `$(cloud-upload) Anti-Slop synced ${payload.issueCount ?? 0} finding(s)`,
                        5000
                    );
                } else {
                    const selection = await vscode.window.showInformationMessage(
                        `Synced ${payload.issueCount ?? 0} finding(s) across ${results.length} file(s) to Anti-Slop Audit Queue.`,
                        'Open Audit Report'
                    );
                    if (selection === 'Open Audit Report') {
                        await vscode.env.openExternal(vscode.Uri.parse(reportUrl));
                    }
                }
            } catch (err: unknown) {
                const msg = err instanceof Error ? err.message : String(err);
                this.outputChannel.appendLine(`[Sync Error] ${msg}`);
                vscode.window.showErrorMessage(`Dashboard sync failed: ${msg}`);
            }
        };

        if (options?.silent) {
            await runUpload();
            return;
        }

        await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: 'Syncing Anti-Slop results to dashboard...',
                cancellable: false
            },
            runUpload
        );
    }
}

export function activate(context: vscode.ExtensionContext) {
    const analyzer = new AntiSlopAnalyzer(context);

    // Register Activity Bar Tree Views & Virtual Diff Content Provider
    vscode.window.registerTreeDataProvider('antiSlopResults', analyzer.resultsTreeProvider);
    vscode.window.registerTreeDataProvider('antiSlopPipelines', analyzer.pipelinesTreeProvider);
    context.subscriptions.push(
        vscode.workspace.registerTextDocumentContentProvider(
            'antislop-refactor',
            analyzer.refactorContentProvider
        )
    );

    // Register Zero-API Deterministic Quick Fix Provider
    context.subscriptions.push(
        vscode.languages.registerCodeActionsProvider(
            ['typescript', 'typescriptreact', 'javascript', 'javascriptreact'],
            new AntiSlopCodeActionProvider((uri) => analyzer.getLocalIssuesForUri(uri)),
            { providedCodeActionKinds: AntiSlopCodeActionProvider.providedCodeActionKinds }
        )
    );

    // 1. API Key Configuration & Helper Commands
    context.subscriptions.push(
        vscode.commands.registerCommand('anti-slop.configureApiKey', async () => {
            await analyzer.configureApiKey();
        }),
        vscode.commands.registerCommand('anti-slop.getFreeApiKey', async () => {
            await GeminiService.openAiStudioForFreeKey();
        }),
        vscode.commands.registerCommand('anti-slop.testApiKey', async () => {
            await analyzer.testApiKey();
        }),
        vscode.commands.registerCommand('anti-slop.clearResults', () => {
            analyzer.clearResults();
        })
    );

    // 2. File Analysis Commands
    context.subscriptions.push(
        vscode.commands.registerCommand('anti-slop.analyzeFile', async () => {
            const editor = vscode.window.activeTextEditor;
            if (!editor) {
                vscode.window.showErrorMessage('No active file to analyze');
                return;
            }
            await analyzer.analyzeFile(editor.document.uri);
        }),
        vscode.commands.registerCommand('anti-slop.analyzeFileUnified', async () => {
            const editor = vscode.window.activeTextEditor;
            if (!editor) {
                vscode.window.showErrorMessage('No active file to analyze');
                return;
            }
            await analyzer.analyzeFile(editor.document.uri, true);
        }),
        vscode.commands.registerCommand('anti-slop.analyzeFileWithSkills', async () => {
            const editor = vscode.window.activeTextEditor;
            if (!editor) {
                vscode.window.showErrorMessage('No active file to analyze');
                return;
            }
            await analyzer.analyzeFileWithSkills(editor.document.uri);
        }),
        vscode.commands.registerCommand('anti-slop.selectSkills', async () => {
            const editor = vscode.window.activeTextEditor;
            if (!editor) {
                vscode.window.showErrorMessage('No active file to analyze');
                return;
            }
            await analyzer.selectAndAnalyzeWithSkills(editor.document.uri);
        }),
        vscode.commands.registerCommand('anti-slop.analyzeByCategory', async () => {
            const editor = vscode.window.activeTextEditor;
            if (!editor) {
                vscode.window.showErrorMessage('No active file to analyze');
                return;
            }
            await analyzer.analyzeByCategory(editor.document.uri);
        }),
        vscode.commands.registerCommand('anti-slop.listSkills', async () => {
            await analyzer.listSkills();
        })
    );

    // 3. Workspace & Pipeline Commands
    context.subscriptions.push(
        vscode.commands.registerCommand('anti-slop.analyzeWorkspace', async () => {
            await analyzer.analyzeWorkspace();
        }),
        vscode.commands.registerCommand('anti-slop.showReport', () => {
            analyzer.showReport();
        }),
        vscode.commands.registerCommand('anti-slop.createPipeline', async () => {
            await analyzer.createPipeline();
        }),
        vscode.commands.registerCommand('anti-slop.scanLocalOnly', async () => {
            const editor = vscode.window.activeTextEditor;
            if (!editor) {
                vscode.window.showErrorMessage('No active file to analyze');
                return;
            }
            await analyzer.analyzeFile(editor.document.uri, true, true);
        }),
        vscode.commands.registerCommand('anti-slop.fixDeterministic', async () => {
            const editor = vscode.window.activeTextEditor;
            if (!editor) {
                vscode.window.showErrorMessage('No active file to fix');
                return;
            }
            await analyzer.fixDeterministic(editor.document.uri);
        }),
        vscode.commands.registerCommand('anti-slop.refactorHotspot', async () => {
            const editor = vscode.window.activeTextEditor;
            if (!editor) {
                vscode.window.showErrorMessage('No active file to refactor');
                return;
            }
            await analyzer.refactorHotspot(editor.document.uri);
        }),
        vscode.commands.registerCommand('anti-slop.signIn', async () => {
            await analyzer.signInWithSupabase();
        }),
        vscode.commands.registerCommand('anti-slop.authStatus', async () => {
            await analyzer.showAuthStatus();
        }),
        vscode.commands.registerCommand('anti-slop.signOut', async () => {
            await analyzer.signOutSupabase();
        }),
        vscode.commands.registerCommand('anti-slop.configureDashboardToken', async () => {
            await analyzer.configureDashboardToken();
        }),
        vscode.commands.registerCommand('anti-slop.syncToDashboard', async () => {
            await analyzer.syncToDashboard();
        })
    );

    // 4. Auto-analyze on Save Listener (runs deterministic SWC AST scan locally with 0 AI calls)
    context.subscriptions.push(
        vscode.workspace.onDidSaveTextDocument(async (document) => {
            const config = vscode.workspace.getConfiguration('antiSlop');
            if (config.get<boolean>('autoAnalyzeOnSave')) {
                await analyzer.analyzeFile(document.uri, true, true, { silentSync: true });
            }
        })
    );
}

export function deactivate() {}
