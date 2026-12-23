// A line to type on, with its name above it
import React, { useId } from 'react';

/** @param {any} props `hint`: a dim line under it. The rest goes to the input. */
export default function Entry({ label, hint = '', ...rest }) {
  const id = useId();
  return (
    <div className="entry">
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-describedby={hint ? `${id}h` : undefined} {...rest} />
      {hint && (
        <small className="dim" id={`${id}h`}>
          {hint}
        </small>
      )}
    </div>
  );
}
