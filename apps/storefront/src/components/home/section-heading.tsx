export function SectionHeading({
  eyebrow,
  title,
  description,
  id,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  id?: string;
}) {
  return (
    <header className="mb-10 text-center">
      {eyebrow ? <p className="eyebrow mb-4">{eyebrow}</p> : null}
      <h2 id={id} className="font-serif text-3xl leading-tight text-brown sm:text-4xl">
        {title}
      </h2>
      <span className="gold-rule mt-6" aria-hidden="true" />
      {description ? (
        <p className="mx-auto mt-3 max-w-xl text-sm text-muted">{description}</p>
      ) : null}
    </header>
  );
}
