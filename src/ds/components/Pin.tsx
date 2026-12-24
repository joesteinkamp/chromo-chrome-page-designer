/** The numbered marker that ties a comment to its place on a page or canvas. */
export function Pin({ n, isDone, className = "", ...rest }: { n: number; isDone?: boolean; className?: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const cls = `ds-pin ${isDone ? "ds-pin--done" : ""} ${className}`;
  return rest.onClick ? <button type="button" className={`${cls} ds-pin--button`} aria-label={`Comment ${n}`} {...rest}>{n}</button> : <span className={cls}>{n}</span>;
}
