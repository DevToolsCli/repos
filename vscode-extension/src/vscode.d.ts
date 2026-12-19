declare module 'vscode' {
  export interface Disposable {
    dispose(): unknown;
  }

  export class Uri {
    readonly scheme: string;
    readonly authority: string;
    readonly path: string;
    readonly query: string;
    readonly fragment: string;
    readonly fsPath: string;
    static file(path: string): Uri;
    static parse(value: string): Uri;
    static joinPath(base: Uri, ...pathSegments: string[]): Uri;
    with(change: { scheme?: string; authority?: string; path?: string; query?: string; fragment?: string }): Uri;
    toString(): string;
  }

  export interface WorkspaceFolder {
    readonly uri: Uri;
    readonly name: string;
    readonly index: number;
  }

  export class Position {
    readonly line: number;
    readonly character: number;
    constructor(line: number, character: number);
  }

  export class Range {
    readonly start: Position;
    readonly end: Position;
    constructor(startLine: number, startCharacter: number, endLine: number, endCharacter: number);
    constructor(start: Position, end: Position);
  }

  export class ThemeColor {
    constructor(id: string);
  }

  export class MarkdownString {
    value: string;
    isTrusted?: boolean;
    constructor(value?: string);
    appendMarkdown(value: string): MarkdownString;
    appendCodeblock(value: string, language?: string): MarkdownString;
  }

  export class Hover {
    contents: MarkdownString | string;
    range?: Range;
    constructor(contents: MarkdownString | string, range?: Range);
  }

  export interface TextEditorDecorationType extends Disposable {
    readonly key: string;
  }

  export interface DecorationOptions {
    range: Range;
    hoverMessage?: MarkdownString | string;
    renderOptions?: {
      after?: {
        contentText?: string;
        color?: string | ThemeColor;
        margin?: string;
        fontStyle?: string;
      };
    };
  }

  export interface TextDocument {
    readonly uri: Uri;
    readonly fileName: string;
    readonly lineCount: number;
    lineAt(line: number): { readonly text: string; readonly range: Range };
    getText(): string;
  }

  export interface TextEditor {
    readonly document: TextDocument;
    setDecorations(decorationType: TextEditorDecorationType, rangesOrOptions: readonly (Range | DecorationOptions)[]): void;
  }

  export interface TerminalShellIntegration {
    readonly cwd?: Uri;
  }

  export interface Terminal {
    readonly name: string;
    readonly shellIntegration?: TerminalShellIntegration;
    show(preserveFocus?: boolean): void;
    sendText(text: string, addNewLine?: boolean): void;
    dispose(): void;
  }

  export interface TerminalShellIntegrationChangeEvent {
    readonly terminal: Terminal;
    readonly shellIntegration: TerminalShellIntegration;
  }

  export interface TerminalShellExecutionEvent {
    readonly terminal: Terminal;
    readonly shellIntegration: TerminalShellIntegration;
  }

  export interface StatusBarItem extends Disposable {
    text: string;
    tooltip?: string;
    command?: string;
    show(): void;
    hide(): void;
  }

  export enum StatusBarAlignment {
    Left = 1,
    Right = 2,
  }

  export enum ViewColumn {
    Active = -1,
    Beside = -2,
    One = 1,
    Two = 2,
  }

  export interface Webview {
    options: {
      enableScripts?: boolean;
      localResourceRoots?: readonly Uri[];
    };
    html: string;
    onDidReceiveMessage: (listener: (message: any) => any) => Disposable;
    postMessage(message: any): Thenable<boolean>;
    asWebviewUri(localResource: Uri): Uri;
    readonly cspSource: string;
  }

  export interface WebviewView {
    readonly viewType: string;
    readonly webview: Webview;
    readonly visible: boolean;
    title?: string;
    description?: string;
    show(preserveFocus?: boolean): void;
    onDidDispose: (listener: () => any) => Disposable;
    onDidChangeVisibility: (listener: () => any) => Disposable;
  }

  export interface WebviewViewProvider {
    resolveWebviewView(
      webviewView: WebviewView,
      context: unknown,
      token: unknown
    ): void | Thenable<void>;
  }

  export interface WebviewPanel extends Disposable {
    readonly webview: Webview;
    title: string;
    iconPath?: Uri | { light: Uri; dark: Uri };
    readonly visible: boolean;
    readonly viewColumn?: ViewColumn;
    reveal(viewColumn?: ViewColumn, preserveFocus?: boolean): void;
    onDidDispose: (listener: () => any) => Disposable;
  }

  export interface WebviewPanelSerializer<T = unknown> {
    deserializeWebviewPanel(webviewPanel: WebviewPanel, state: T): Thenable<void> | void;
  }

  export interface Tab {
    readonly label: string;
    readonly input: unknown;
  }

  export interface TabGroup {
    readonly tabs: readonly Tab[];
  }

  export interface TabGroups {
    readonly all: readonly TabGroup[];
    close(tab: Tab | readonly Tab[], preserveFocus?: boolean): Thenable<boolean>;
  }

  export interface Memento {
    get<T>(key: string): T | undefined;
    get<T>(key: string, defaultValue: T): T;
    update(key: string, value: any): Thenable<void>;
  }

  export interface ExtensionContext {
    readonly subscriptions: Disposable[];
    readonly extensionUri: Uri;
    readonly extensionPath: string;
    readonly globalState: Memento;
  }

  export interface WorkspaceConfiguration {
    get<T>(section: string, defaultValue: T): T;
    get<T>(section: string): T | undefined;
  }

  export interface QuickPickItem {
    label: string;
    description?: string;
    detail?: string;
  }

  export interface FileSystemWatcher extends Disposable {
    onDidChange: (listener: (uri: Uri) => any) => Disposable;
    onDidCreate: (listener: (uri: Uri) => any) => Disposable;
    onDidDelete: (listener: (uri: Uri) => any) => Disposable;
  }

  export class RelativePattern {
    constructor(base: WorkspaceFolder | Uri | string, pattern: string);
  }

  export interface TextDocumentContentProvider {
    provideTextDocumentContent(uri: Uri): string | Thenable<string>;
  }

  export namespace workspace {
    export const workspaceFolders: readonly WorkspaceFolder[] | undefined;
    export const workspaceFile: Uri | undefined;
    export function getConfiguration(section?: string): WorkspaceConfiguration;
    export function onDidChangeWorkspaceFolders(listener: () => any): Disposable;
    export function createFileSystemWatcher(
      globPattern: string | RelativePattern,
      ignoreCreateEvents?: boolean,
      ignoreChangeEvents?: boolean,
      ignoreDeleteEvents?: boolean
    ): FileSystemWatcher;
    export function registerTextDocumentContentProvider(
      scheme: string,
      provider: TextDocumentContentProvider
    ): Disposable;
    export function openTextDocument(uri: Uri): Thenable<TextDocument>;
  }

  export namespace window {
    export const activeTextEditor: TextEditor | undefined;
    export const visibleTextEditors: readonly TextEditor[];
    export const activeTerminal: Terminal | undefined;
    export function onDidChangeActiveTextEditor(listener: (editor: TextEditor | undefined) => any): Disposable;
    export function onDidChangeVisibleTextEditors(listener: (editors: readonly TextEditor[]) => any): Disposable;
    export function createTextEditorDecorationType(options: {
      after?: {
        color?: string | ThemeColor;
        margin?: string;
        fontStyle?: string;
      };
      isWholeLine?: boolean;
    }): TextEditorDecorationType;
    export const onDidChangeActiveTerminal:
      | ((listener: (terminal: Terminal | undefined) => any) => Disposable)
      | undefined;
    export const onDidChangeTerminalShellIntegration:
      | ((listener: (event: TerminalShellIntegrationChangeEvent) => any) => Disposable)
      | undefined;
    export const onDidStartTerminalShellExecution:
      | ((listener: (event: TerminalShellExecutionEvent) => any) => Disposable)
      | undefined;
    export const onDidEndTerminalShellExecution:
      | ((listener: (event: TerminalShellExecutionEvent) => any) => Disposable)
      | undefined;
    export const tabGroups: TabGroups | undefined;
    export function registerWebviewPanelSerializer(
      viewType: string,
      serializer: WebviewPanelSerializer
    ): Disposable;
    export function registerWebviewViewProvider(
      viewId: string,
      provider: WebviewViewProvider,
      options?: { webviewOptions?: { retainContextWhenHidden?: boolean } }
    ): Disposable;
    export function createWebviewPanel(
      viewType: string,
      title: string,
      showOptions: ViewColumn | { viewColumn: ViewColumn; preserveFocus?: boolean },
      options?: { enableScripts?: boolean; retainContextWhenHidden?: boolean; localResourceRoots?: readonly Uri[] }
    ): WebviewPanel;
    export function createStatusBarItem(alignment?: StatusBarAlignment, priority?: number): StatusBarItem;
    export function createTerminal(options: { name?: string; cwd?: string }): Terminal;
    export function showInformationMessage(message: string, ...items: string[]): Thenable<string | undefined>;
    export function showWarningMessage(message: string, ...items: string[]): Thenable<string | undefined>;
    export function showErrorMessage(message: string, ...items: string[]): Thenable<string | undefined>;
    export function showInputBox(options?: {
      prompt?: string;
      placeHolder?: string;
      value?: string;
    }): Thenable<string | undefined>;
    export function showQuickPick<T extends QuickPickItem>(
      items: readonly T[],
      options?: { placeHolder?: string }
    ): Thenable<T | undefined>;
    export function showTextDocument(doc: TextDocument, options?: { preview?: boolean }): Thenable<TextEditor>;
  }

  export namespace languages {
    export function registerHoverProvider(
      selector: { scheme?: string; language?: string; pattern?: string },
      provider: {
        provideHover(document: TextDocument, position: Position): Hover | undefined | Thenable<Hover | undefined>;
      }
    ): Disposable;
  }

  export namespace commands {
    export function registerCommand(command: string, callback: (...args: any[]) => any): Disposable;
    export function executeCommand<T = unknown>(command: string, ...rest: any[]): Thenable<T>;
  }

  export interface Extension<T = any> {
    readonly id: string;
    readonly isActive: boolean;
    readonly exports: T;
    activate(): Thenable<T>;
  }

  export namespace extensions {
    export function getExtension<T = any>(extensionId: string): Extension<T> | undefined;
  }

  export namespace env {
    export function openExternal(target: Uri): Thenable<boolean>;
    export const clipboard: {
      writeText(value: string): Thenable<void>;
    };
  }
}
