import { Component, ReactNode } from 'react';

interface PreviewErrorBoundaryProps {
  resetKey: string;
  children: ReactNode;
}

interface PreviewErrorBoundaryState {
  failed: boolean;
  resetKey: string;
}

export class PreviewErrorBoundary extends Component<
  PreviewErrorBoundaryProps,
  PreviewErrorBoundaryState
> {
  state = { failed: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  static getDerivedStateFromProps(
    { resetKey }: PreviewErrorBoundaryProps,
    state: PreviewErrorBoundaryState
  ) {
    return resetKey === state.resetKey ? null : { failed: false, resetKey };
  }

  render() {
    if (!this.state.failed) return this.props.children;

    return (
      <p role="alert" className="text-sm text-pretty text-red-700">
        The preview could not be shown. Your text is still in the editor.{' '}
        <button
          type="button"
          className="font-bold underline focus-visible:outline-red-700"
          onClick={() => this.setState({ failed: false })}
        >
          Retry preview
        </button>
      </p>
    );
  }
}
