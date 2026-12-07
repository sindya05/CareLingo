import { useState } from 'react';
import Icon from './Icon';

/**
 * PasswordInput — presentation wrapper around a password field with an
 * accessible show/hide (eye) toggle. Preserves the exact input props/behaviour
 * of the field it replaces (value, onChange, autoComplete, id, aria-label...).
 * The toggle is type="button" so it can never submit the form, and toggling
 * only switches the input's type — the value is never cleared.
 * All other props are forwarded to the underlying <input>.
 */
export default function PasswordInput({ id, value, onChange, autoComplete, placeholder, ariaLabel, ...rest }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="pw-wrap">
      <input
        id={id}
        className="input pw-input"
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        autoComplete={autoComplete}
        placeholder={placeholder}
        aria-label={ariaLabel}
        {...rest}
      />
      <button
        type="button"
        className="pw-toggle"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        title={visible ? 'Hide password' : 'Show password'}
      >
        <Icon name={visible ? 'eyeOff' : 'eye'} size={22} />
      </button>
    </div>
  );
}
