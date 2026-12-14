document.documentElement.classList.add('js');

const nav = document.getElementById('site-nav');
const burger = document.querySelector('.burger');

function setNav(open) {
  nav.dataset.open = String(open);
  burger.setAttribute('aria-expanded', String(open));
  burger.setAttribute('aria-label', open ? 'Закрыть меню' : 'Открыть меню');
}

burger.addEventListener('click', () => {
  setNav(nav.dataset.open !== 'true');
});

nav.addEventListener('click', (event) => {
  if (event.target.closest('a')) setNav(false);
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && nav.dataset.open === 'true') {
    setNav(false);
    burger.focus();
  }
});

const form = document.getElementById('booking-form');
const success = document.getElementById('form-success');

if (form && success) {
  function digits(value) {
    return value.replace(/\D/g, '');
  }

  function setFieldState(input, invalid) {
    const field = input.closest('.field');
    field.classList.toggle('invalid', invalid);
    input.setAttribute('aria-invalid', String(invalid));
  }

  function validateName(input) {
    const ok = input.value.trim().length >= 2;
    setFieldState(input, !ok);
    return ok;
  }

  function validatePhone(input) {
    const count = digits(input.value).length;
    const ok = count >= 9 && count <= 12;
    setFieldState(input, !ok);
    return ok;
  }

  form.elements.name.addEventListener('blur', (e) => validateName(e.target));
  form.elements.phone.addEventListener('blur', (e) => validatePhone(e.target));
  form.elements.name.addEventListener('input', (e) => {
    if (e.target.closest('.field').classList.contains('invalid')) validateName(e.target);
  });
  form.elements.phone.addEventListener('input', (e) => {
    if (e.target.closest('.field').classList.contains('invalid')) validatePhone(e.target);
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const nameOk = validateName(form.elements.name);
    const phoneOk = validatePhone(form.elements.phone);

    if (!nameOk || !phoneOk) {
      const firstInvalid = form.querySelector('.field.invalid input');
      if (firstInvalid) firstInvalid.focus();
      success.classList.remove('visible');
      return;
    }

    form.reset();
    success.classList.add('visible');
    success.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
}

const revealables = document.querySelectorAll('.reveal');
if (revealables.length) {
  const reveal = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('is-in');
      reveal.unobserve(entry.target);
    }
  }, { rootMargin: '0px 0px -10% 0px' });
  revealables.forEach((el) => reveal.observe(el));
}