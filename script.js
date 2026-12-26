/* ==========================================================
   Oval Services Ltd | Site scripts
   ========================================================== */

(function () {
  'use strict';

  // Web address from your form service (such as Formspree). Until this is set, the form cannot send.
  // When this is set, name the form service in section 5 of privacy.html.
  const FORM_ENDPOINT = '';

  document.documentElement.classList.remove('no-js');

  const header = document.querySelector('.site-header');
  const navToggle = document.querySelector('.nav-toggle');
  const siteNav = document.getElementById('site-nav');
  const backToTop = document.querySelector('.back-to-top');
  const navLinks = document.querySelectorAll('.site-nav a[href^="#"]:not(.btn)');
  const yearEl = document.getElementById('year');

  /* ---------- Footer year ---------- */
  if (yearEl) {
    yearEl.textContent = new Date().getFullYear();
  }

  /* ---------- Mobile navigation ---------- */
  function setMenu(open) {
    siteNav.classList.toggle('open', open);
    navToggle.setAttribute('aria-expanded', String(open));
    navToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    document.body.style.overflow = open ? 'hidden' : '';
  }

  if (navToggle && siteNav) {
    navToggle.addEventListener('click', function () {
      setMenu(!siteNav.classList.contains('open'));
    });

    // Close menu when a link is tapped
    siteNav.querySelectorAll('a').forEach(function (link) {
      link.addEventListener('click', function () {
        setMenu(false);
      });
    });

    // Close with Escape key
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && siteNav.classList.contains('open')) {
        setMenu(false);
        navToggle.focus();
      }
    });

    // Reset menu state when resizing to desktop
    window.addEventListener('resize', function () {
      if (window.innerWidth > 960) {
        setMenu(false);
      }
    });
  }

  /* ---------- Header shadow + back-to-top visibility ---------- */
  function onScroll() {
    const y = window.scrollY;
    if (header) header.classList.toggle('scrolled', y > 10);
    if (backToTop) backToTop.classList.toggle('visible', y > 600);
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ---------- Highlight active nav link ---------- */
  const sectionIds = Array.from(navLinks).map(function (a) {
    return a.getAttribute('href').slice(1);
  });
  const sections = sectionIds
    .map(function (id) { return document.getElementById(id); })
    .filter(Boolean);

  if ('IntersectionObserver' in window && sections.length) {
    const navObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          navLinks.forEach(function (link) {
            link.classList.toggle('active', link.getAttribute('href') === '#' + entry.target.id);
          });
        }
      });
    }, { rootMargin: '-45% 0px -50% 0px' });

    sections.forEach(function (section) { navObserver.observe(section); });
  }

  /* ---------- Scroll reveal ---------- */
  const revealEls = document.querySelectorAll('.reveal');

  if ('IntersectionObserver' in window) {
    const revealObserver = new IntersectionObserver(function (entries, observer) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in-view');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });

    revealEls.forEach(function (el, i) {
      // Gentle stagger for items that sit in the same grid
      el.style.transitionDelay = (i % 4) * 80 + 'ms';
      revealObserver.observe(el);
    });
  } else {
    revealEls.forEach(function (el) { el.classList.add('in-view'); });
  }

  /* ---------- Count-up statistics ---------- */
  const statNumbers = document.querySelectorAll('.stat-number[data-count]');

  function animateCount(el) {
    const target = parseInt(el.getAttribute('data-count'), 10);
    if (isNaN(target)) return;

    const duration = 1400;
    const start = performance.now();

    function frame(now) {
      const progress = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = Math.round(eased * target);
      if (progress < 1) requestAnimationFrame(frame);
    }

    requestAnimationFrame(frame);
  }

  if ('IntersectionObserver' in window && statNumbers.length) {
    const statObserver = new IntersectionObserver(function (entries, observer) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          animateCount(entry.target);
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.6 });

    statNumbers.forEach(function (el) { statObserver.observe(el); });
  }

  /* ---------- Back to top ---------- */
  if (backToTop) {
    backToTop.addEventListener('click', function (e) {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  /* ---------- Quote form validation ---------- */
  const form = document.getElementById('quote-form');

  if (form) {
    const statusEl = form.querySelector('.form-status');
    const submitBtn = form.querySelector('button[type="submit"]');

    const rules = {
      name: {
        validate: function (v) { return v.trim().length >= 2; },
        message: 'Please enter your name.'
      },
      email: {
        validate: function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()); },
        message: 'Please enter a valid email address.'
      },
      phone: {
        // Optional field, but if provided must look like a UK number
        validate: function (v) {
          if (!v.trim()) return true;
          const digits = v.replace('(0)', '').replace(/[\s()+-]/g, '');
          return /^(0|44)\d{9,10}$/.test(digits);
        },
        message: 'Please enter a valid UK phone number, or leave it blank.'
      },
      sector: {
        validate: function (v) { return v !== ''; },
        message: 'Please select a sector.'
      }
    };

    function getField(name) {
      return form.elements[name];
    }

    function showError(name, message) {
      const field = getField(name);
      const wrapper = field && field.closest('.field');
      const errorEl = form.querySelector('[data-error-for="' + name + '"]');
      if (wrapper) wrapper.classList.add('has-error');
      if (errorEl) errorEl.textContent = message || '';
      if (field) field.setAttribute('aria-invalid', 'true');
    }

    function clearError(name) {
      const field = getField(name);
      const wrapper = field && field.closest('.field');
      const errorEl = form.querySelector('[data-error-for="' + name + '"]');
      if (wrapper) wrapper.classList.remove('has-error');
      if (errorEl) errorEl.textContent = '';
      if (field) field.removeAttribute('aria-invalid');
    }

    function validateField(name) {
      const rule = rules[name];
      const field = getField(name);
      if (!rule || !field) return true;

      if (!rule.validate(field.value)) {
        showError(name, rule.message);
        return false;
      }
      clearError(name);
      return true;
    }

    // Live feedback once a field has been touched
    Object.keys(rules).forEach(function (name) {
      const field = getField(name);
      if (!field) return;
      field.addEventListener('blur', function () {
        if (field.value !== '' || field.required) validateField(name);
      });
      field.addEventListener('input', function () {
        if (field.closest('.field').classList.contains('has-error')) {
          validateField(name);
        }
      });
    });

    function finish(message, sent) {
      statusEl.textContent = message;
      statusEl.classList.add(sent ? 'success' : 'failure');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Send My Enquiry';
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      statusEl.textContent = '';
      statusEl.className = 'form-status';

      // Validate everything, focusing the first invalid field
      let firstInvalid = null;
      Object.keys(rules).forEach(function (name) {
        const ok = validateField(name);
        if (!ok && !firstInvalid) firstInvalid = getField(name);
      });

      if (firstInvalid) {
        firstInvalid.focus();
        statusEl.textContent = 'Please check the highlighted fields.';
        statusEl.classList.add('failure');
        return;
      }

      // Collect the form data
      const data = {
        name: form.name.value.trim(),
        company: form.company.value.trim(),
        email: form.email.value.trim(),
        phone: form.phone.value.trim(),
        sector: form.sector.value,
        date: form.date.value,
        services: Array.from(form.querySelectorAll('input[name="services"]:checked')).map(function (cb) {
          return cb.value;
        }),
        message: form.message.value.trim()
      };

      submitBtn.disabled = true;
      submitBtn.textContent = 'Sending...';

      // Never tell a visitor their enquiry was sent unless it was.
      if (!FORM_ENDPOINT) {
        finish('Sorry, our online form isn\u2019t switched on yet, so your enquiry has not been sent.', false);
        return;
      }

      fetch(FORM_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(data)
      }).then(function (res) {
        if (!res.ok) throw new Error('Form service returned ' + res.status);
        form.reset();
        finish('Thank you! Diolch. We\u2019ll be in touch within one working day.', true);
      }).catch(function (err) {
        console.error(err);
        finish('Sorry, your enquiry could not be sent. Please try again, or call or email us.', false);
      });
    });
  }
})();
