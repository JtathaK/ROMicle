import { useState } from 'react';

/** The system's logo, or its name in text when there's no logo to show. */
export function SystemLogo({ id, name }: { id: string; name: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span className="system-logo-text">{name}</span>;
  return (
    <img
      className="system-logo"
      src={`/api/system-art/${id}/logo`}
      alt={name}
      onError={() => setFailed(true)}
    />
  );
}

/** A photo of the console with its logo on top. */
export function SystemFanart({
  id,
  name,
  children,
}: {
  id: string;
  name: string;
  children?: React.ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="fanart">
      {!failed && (
        <img
          className="photo"
          src={`/api/system-art/${id}/fanart`}
          alt=""
          onError={() => setFailed(true)}
        />
      )}
      <div className="over">
        <SystemLogo id={id} name={name} />
        {children}
      </div>
    </div>
  );
}
