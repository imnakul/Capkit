/** Marks something that arrived recently and has not been opened yet. */
export function NewLabel(): React.JSX.Element {
  return <span aria-hidden="true" className="ml-auto rounded-full bg-accent px-1.5 text-caption font-medium text-accent-ink">New</span>;
}
