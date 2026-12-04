'use client';

import { useEffect, useRef } from 'react';

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type Feedback = 'invalid' | 'valid';
type FieldState = {
  touched: boolean;
  message: HTMLSpanElement | null;
  messageId: string;
  originalFeedback: string | null;
  lastFeedback: Feedback | null;
  originalInvalid: string | null;
  ownsInvalid: boolean;
  customError: string | null;
};

let nextMessageId = 0;

function fieldFrom(target: EventTarget | null): Field | null {
  if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement)) return null;
  if (!target.form || target.disabled || !target.willValidate || target.closest('[data-hr-feedback-skip]')) return null;
  if ('readOnly' in target && target.readOnly) return null;
  if (target instanceof HTMLInputElement && ['hidden', 'button', 'submit', 'reset', 'image'].includes(target.type)) return null;
  return target;
}

function labelFor(field: Field): string {
  const explicit = field.getAttribute('aria-label');
  if (explicit) return explicit;
  const label = field.labels?.[0]?.cloneNode(true) as HTMLElement | undefined;
  label?.querySelectorAll('input,select,textarea,button,small,.required,.hr-field-message').forEach(node => node.remove());
  return label?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 100) || 'Поле';
}

function errorFor(field: Field): string {
  const validity = field.validity;
  if (validity.customError) return field.validationMessage;
  if (validity.badInput) return field instanceof HTMLInputElement && field.type === 'number' ? 'Введите число.' : 'Проверьте формат значения.';
  if (validity.valueMissing) return field instanceof HTMLSelectElement ? 'Выберите значение из списка.' : field instanceof HTMLInputElement && field.type === 'file' ? 'Выберите файл.' : 'Заполните это поле.';
  if (validity.typeMismatch) return field instanceof HTMLInputElement && field.type === 'email' ? 'Укажите адрес электронной почты.' : 'Укажите полный адрес сайта.';
  if (validity.tooShort) return `Введите не менее ${field instanceof HTMLSelectElement ? 0 : field.minLength} символов.`;
  if (validity.tooLong) return `Допустимо не более ${field instanceof HTMLSelectElement ? 0 : field.maxLength} символов.`;
  if (validity.patternMismatch) return field.title || 'Проверьте формат значения.';
  if (field instanceof HTMLInputElement && validity.rangeUnderflow) return `Минимальное значение: ${field.min}.`;
  if (field instanceof HTMLInputElement && validity.rangeOverflow) return `Максимальное значение: ${field.max}.`;
  if (validity.stepMismatch) return 'Укажите допустимое значение для этого поля.';
  return 'Проверьте значение в этом поле.';
}

function canShowSuccess(field: Field): boolean {
  if (!field.value.trim()) return false;
  if (field instanceof HTMLInputElement) {
    if (['password', 'checkbox', 'radio', 'file', 'range', 'color'].includes(field.type)) return false;
    if (/password/i.test(field.autocomplete)) return false;
  }
  return true;
}

/** Enhances native form validation; it never treats a submit as a successful save. */
export default function FormFeedback() {
  const announcement = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const states = new WeakMap<Field, FieldState>();
    const tracked = new Set<Field>();
    let focusFrame: number | null = null;
    let firstInvalid: Field | null = null;
    let disposed = false;

    function stateFor(field: Field): FieldState {
      let state = states.get(field);
      if (!state) {
        let messageId: string;
        do { messageId = `hr-field-feedback-${++nextMessageId}`; } while (document.getElementById(messageId));
        state = { touched: false, message: null, messageId, originalFeedback: field.getAttribute('data-hr-feedback'), lastFeedback: null, originalInvalid: field.getAttribute('aria-invalid'), ownsInvalid: false, customError: null };
        states.set(field, state);
        tracked.add(field);
      }
      return state;
    }

    function releaseInvalid(field: Field, state: FieldState) {
      if (state.ownsInvalid && field.getAttribute('aria-invalid') === 'true') {
        if (state.originalInvalid === null) field.removeAttribute('aria-invalid');
        else field.setAttribute('aria-invalid', state.originalInvalid);
      }
      state.ownsInvalid = false;
    }

    function clearMessage(field: Field, state: FieldState) {
      state.message?.remove();
      state.message = null;
      const descriptions = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== state.messageId);
      if (descriptions.length) field.setAttribute('aria-describedby', descriptions.join(' '));
      else field.removeAttribute('aria-describedby');
    }

    function clearFeedback(field: Field, state: FieldState) {
      clearMessage(field, state);
      releaseInvalid(field, state);
      if (field.getAttribute('data-hr-feedback') === state.lastFeedback) {
        if (state.originalFeedback === null) field.removeAttribute('data-hr-feedback');
        else field.setAttribute('data-hr-feedback', state.originalFeedback);
      }
      field.classList.remove('hr-field-shake');
      state.lastFeedback = null;
    }

    function syncCustomValidity(field: Field, state: FieldState) {
      // Do not overwrite a custom error that belongs to the form or its API logic.
      if (field.validity.customError && field.validationMessage !== state.customError) return;
      if (state.customError !== null) field.setCustomValidity('');
      state.customError = null;
      const textField = field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement && ['text', 'search', 'email', 'url', 'tel'].includes(field.type);
      let message = '';
      if (textField && field.required && !field.value.trim()) message = 'Заполните это поле.';
      else if (field instanceof HTMLInputElement && field.type === 'tel' && field.dataset.hrValidation === 'phone' && field.value.trim()) {
        const digits = field.value.replace(/\D/g, '');
        if (!/^[+\d\s()\-]+$/.test(field.value) || digits.length < 10 || digits.length > 15) message = 'Укажите телефон: от 10 до 15 цифр. Допустимы +, пробелы, скобки и дефис.';
      }
      if (message) { field.setCustomValidity(message); state.customError = message; }
    }

    function update(field: Field, animateInvalid = false) {
      const state = stateFor(field);
      syncCustomValidity(field, state);
      if (!state.touched) return;
      const invalid = !field.validity.valid;
      const foreignInvalid = field.getAttribute('aria-invalid') === 'true' && !state.ownsInvalid;
      if (!invalid && (foreignInvalid || !canShowSuccess(field))) { clearFeedback(field, state); return; }
      const feedback: Feedback = invalid ? 'invalid' : 'valid';
      if (state.lastFeedback !== feedback) field.setAttribute('data-hr-feedback', feedback);
      state.lastFeedback = feedback;
      if (invalid && !state.ownsInvalid && field.getAttribute('aria-invalid') !== 'true') {
        state.originalInvalid = field.getAttribute('aria-invalid');
        field.setAttribute('aria-invalid', 'true');
        state.ownsInvalid = true;
      } else if (!invalid) releaseInvalid(field, state);
      if (!state.message) {
        state.message = document.createElement('span');
        state.message.id = state.messageId;
        state.message.className = 'hr-field-message';
        // Keep a wrapping label's name stable. The explicit description remains readable.
        state.message.setAttribute('aria-hidden', 'true');
      }
      if (!state.message.isConnected) field.insertAdjacentElement('afterend', state.message);
      state.message.dataset.state = feedback;
      const message = invalid ? errorFor(field) : field instanceof HTMLSelectElement ? 'Значение выбрано.' : 'Поле заполнено.';
      if (state.message.textContent !== message) state.message.textContent = message;
      const descriptions = new Set((field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean));
      descriptions.add(state.messageId);
      field.setAttribute('aria-describedby', [...descriptions].join(' '));
      if (invalid && animateInvalid) {
        field.classList.remove('hr-field-shake');
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          void field.offsetWidth;
          field.classList.add('hr-field-shake');
        }
      } else if (!invalid) field.classList.remove('hr-field-shake');
    }

    function prepareForm(form: HTMLFormElement) {
      for (const control of Array.from(form.elements)) {
        const field = fieldFrom(control);
        if (field) syncCustomValidity(field, stateFor(field));
      }
    }

    function onInvalid(event: Event) {
      const field = fieldFrom(event.target);
      if (!field) return;
      event.preventDefault();
      stateFor(field).touched = true;
      update(field, true);
      if (!firstInvalid) firstInvalid = field;
      if (focusFrame !== null) return;
      focusFrame = requestAnimationFrame(() => {
        focusFrame = null;
        const target = firstInvalid;
        firstInvalid = null;
        if (disposed || !target?.isConnected) return;
        target.focus();
        if (document.activeElement !== target && announcement.current) announcement.current.textContent = `${labelFor(target)}: ${errorFor(target)}`;
      });
    }

    function onEdit(event: Event) {
      const field = fieldFrom(event.target);
      if (!field) return;
      const state = stateFor(field);
      const wasInvalid = state.lastFeedback === 'invalid';
      state.touched = true;
      update(field);
      if (wasInvalid && field.validity.valid && canShowSuccess(field) && announcement.current) announcement.current.textContent = `${labelFor(field)}: значение корректно.`;
    }

    function onBlur(event: Event) {
      const field = fieldFrom(event.target);
      if (!field) return;
      const state = stateFor(field);
      const wasInvalid = state.lastFeedback === 'invalid';
      state.touched = true;
      update(field, !wasInvalid);
      if (!field.validity.valid && announcement.current) announcement.current.textContent = `${labelFor(field)}: ${errorFor(field)}`;
    }

    function onClick(event: MouseEvent) {
      const button = event.target instanceof Element ? event.target.closest('button,input[type="submit"],input[type="image"]') : null;
      if (!(button instanceof HTMLButtonElement || button instanceof HTMLInputElement) || button.type !== 'submit' && button.type !== 'image') return;
      if (button.form && !button.form.noValidate && !button.formNoValidate) prepareForm(button.form);
    }

    function onKeyDown(event: KeyboardEvent) {
      const field = fieldFrom(event.target);
      if (event.key === 'Enter' && !event.isComposing && field instanceof HTMLInputElement && field.form && !field.form.noValidate) prepareForm(field.form);
    }

    function onSubmit(event: Event) {
      if (!(event.target instanceof HTMLFormElement) || event.target.noValidate) return;
      const submitter = (event as SubmitEvent).submitter;
      if ((submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement) && submitter.formNoValidate) return;
      prepareForm(event.target);
      const invalid = Array.from(event.target.elements).some(control => {
        const field = fieldFrom(control);
        return field && !field.validity.valid;
      });
      // Also covers requestSubmit after programmatic value changes, before React's API call.
      if (invalid) {
        event.preventDefault();
        event.stopPropagation();
        event.target.reportValidity();
        return;
      }
      // Valid fields are filled correctly; this never announces a successful server save.
      for (const control of Array.from(event.target.elements)) {
        const field = fieldFrom(control);
        if (field) { stateFor(field).touched = true; update(field); }
      }
    }

    function onReset(event: Event) {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      queueMicrotask(() => {
        if (disposed) return;
        for (const control of Array.from(form.elements)) {
          const field = control as Field;
          const state = states.get(field);
          if (state) { clearFeedback(field, state); state.touched = false; if (fieldFrom(field)) syncCustomValidity(field, state); }
        }
      });
    }

    function onAnimationEnd(event: AnimationEvent) {
      if (event.animationName === 'hr-field-invalid' && event.target instanceof Element) event.target.classList.remove('hr-field-shake');
    }

    function reconcile() {
      for (const field of tracked) {
        const state = states.get(field)!;
        if (!field.isConnected) {
          clearFeedback(field, state);
          if (state.customError !== null && field.validationMessage === state.customError) field.setCustomValidity('');
          tracked.delete(field);
          states.delete(field);
        } else if (!fieldFrom(field)) {
          clearFeedback(field, state);
          state.touched = false;
          // Barred controls hide validationMessage. Keep ownership until they become editable.
          if (field.willValidate && state.customError !== null && field.validationMessage === state.customError) {
            field.setCustomValidity('');
            state.customError = null;
          }
        } else update(field);
      }
      document.querySelectorAll('form input[required],form textarea[required],form input[data-hr-validation="phone"]').forEach(control => {
        const field = fieldFrom(control);
        if (field) syncCustomValidity(field, stateFor(field));
      });
    }

    document.addEventListener('invalid', onInvalid, true);
    document.addEventListener('input', onEdit, true);
    document.addEventListener('change', onEdit, true);
    document.addEventListener('focusout', onBlur, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('submit', onSubmit, true);
    document.addEventListener('reset', onReset, true);
    document.addEventListener('animationend', onAnimationEnd, true);
    const observer = new MutationObserver(reconcile);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['required', 'disabled', 'readonly', 'type', 'data-hr-validation', 'data-hr-feedback-skip'] });
    reconcile();

    return () => {
      disposed = true;
      observer.disconnect();
      if (focusFrame !== null) cancelAnimationFrame(focusFrame);
      document.removeEventListener('invalid', onInvalid, true);
      document.removeEventListener('input', onEdit, true);
      document.removeEventListener('change', onEdit, true);
      document.removeEventListener('focusout', onBlur, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('submit', onSubmit, true);
      document.removeEventListener('reset', onReset, true);
      document.removeEventListener('animationend', onAnimationEnd, true);
      for (const field of tracked) {
        const state = states.get(field)!;
        clearFeedback(field, state);
        if (state.customError !== null && field.validationMessage === state.customError) field.setCustomValidity('');
      }
      tracked.clear();
    };
  }, []);

  return <span ref={announcement} className="hr-form-announcement" role="status" aria-live="polite" aria-atomic="true" />;
}
