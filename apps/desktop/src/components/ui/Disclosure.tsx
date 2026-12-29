type DisclosureBodyProps = {
  id: string;
  open: boolean;
  className?: string;
  children: React.ReactNode;
};

/**
 * The part of a section that folds away. It glides open in 220 ms and closes in 160 ms, and is `inert`
 * while closed so focus and the accessibility tree skip it.
 */
export function DisclosureBody({ id, open, className = "", children }: DisclosureBodyProps): React.JSX.Element {
  const pace = open ? "duration-settle" : "duration-quick";
  return (
    <div
      className={`grid transition-[grid-template-rows] ease-settle motion-reduce:transition-none ${pace} ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
      id={id}
      inert={!open}
    >
      <div className={`min-h-0 overflow-hidden transition-opacity ease-settle ${pace} ${open ? "opacity-100" : "opacity-0"}`}>
        <div className={className}>{children}</div>
      </div>
    </div>
  );
}
