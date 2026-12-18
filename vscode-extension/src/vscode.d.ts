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

  export interface TextDocument {
    readonly uri: Uri;
    readonly fileName: string;
    getText(): string;
  }

  export interface TextEditor {
    readonly document: TextDocument;
  }

  export interface Terminal {
    readonly name: string;
    show(preserveFocus?: boolean): void;
    sendText(text: string, addNewLine?: boolean): void;
    dispose(): void;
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
    readonly visible: boolean;
    reveal(viewColumn?: ViewColumn, preserveFocus?: boolean): void;
    onDidDispose: (listener: () => any) => Disposable;
  }

  export interface ExtensionContext {
    readonly subscriptions: Disposable[];
    readonly extensionUri: Uri;
    readonly extensionPath: string;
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
    export function onDidChangeActiveTextEditor(listener: (editor: TextEditor | undefined) => any): Disposable;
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

  export namespace commands {
    export function registerCommand(command: string, callback: (...args: any[]) => any): Disposable;
    export function executeCommand<T = unknown>(command: string, ...rest: any[]): Thenable<T>;
  }

  export namespace env {
    export function openExternal(target: Uri): Thenable<boolean>;
    export const clipboard: {
      writeText(value: string): Thenable<void>;
    };
  }
}
