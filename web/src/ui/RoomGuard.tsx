import { Component, type ReactNode } from 'react';

interface Props { /** Where you are. Going somewhere else starts afresh. */ at: string; children: ReactNode }

/** When one page breaks, the town, the buttons and the way out stay. */
export class RoomGuard extends Component<Props, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError(): { broken: boolean } { return { broken: true }; }
  override componentDidCatch(error: unknown): void { console.error('[page]', error); }
  override componentDidUpdate(before: Props): void { if (this.state.broken && before.at !== this.props.at) this.setState({ broken: false }); }
  override render(): ReactNode {
    if (!this.state.broken) return this.props.children;
    return (
      <div className="broken" role="alert">
        <h2>This page has a problem</h2>
        <p>Nothing you saved is lost. If it happens again, start Dev Factory again.</p>
        <button type="button" className="go" onClick={() => this.setState({ broken: false })}>Try again</button>
      </div>
    );
  }
}
