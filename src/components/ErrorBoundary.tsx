import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  error: Error | null;
  confirmingReset: boolean;
  resetError: string | null;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null, confirmingReset: false, resetError: null };

  static getDerivedStateFromError(error: unknown): State {
    return {
      error: error instanceof Error ? error : new Error(typeof error === 'string' ? error : '未知渲染错误'),
      confirmingReset: false,
      resetError: null,
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('页面渲染失败', error, info.componentStack);
  }

  private resetLocalData = () => {
    if (!this.state.confirmingReset) {
      this.setState({ confirmingReset: true, resetError: null });
      return;
    }
    try {
      // 应急恢复不依赖可能已损坏的 store；只删业务存档，保留 ark-agreement。
      window.localStorage.removeItem('arknights-pass-collection');
      window.location.reload();
    } catch {
      this.setState({ confirmingReset: false, resetError: '无法清空本机存档，请检查浏览器存储是否可用后重试。' });
    }
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="flex min-h-dvh w-full items-center justify-center bg-surface px-4 py-16 text-center text-ink">
        <div className="w-full max-w-md" role="alert">
          <h1 className="text-base font-semibold text-danger">页面出错了</h1>
          <p className="mt-2 break-words text-xs text-muted">{this.state.error.message}</p>
          <button
            type="button"
            className="btn-ghost mt-4"
            onClick={() => this.setState({ error: null, confirmingReset: false, resetError: null })}
          >
            重新渲染
          </button>
          <p className="mt-3 text-[11px] leading-5 text-muted">
            收集数据保存在本机，重新渲染或刷新不会丢失。若反复出错，可清空本机存档后重启。
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button type="button" className="btn btn-danger" onClick={this.resetLocalData}>
              {this.state.confirmingReset ? '再次点击确认清空并重启' : '清空本机数据并重启'}
            </button>
            {this.state.confirmingReset && (
              <button type="button" className="btn-ghost" onClick={() => this.setState({ confirmingReset: false })}>
                取消
              </button>
            )}
          </div>
          {this.state.confirmingReset && (
            <p className="mt-3 text-xs leading-5 text-danger">
              将永久删除收集进度、导入目录、自定义页、物品和设置，无法撤销；协议同意记录保留。
            </p>
          )}
          {this.state.resetError && <p className="mt-3 text-xs text-danger">{this.state.resetError}</p>}
        </div>
      </main>
    );
  }
}
