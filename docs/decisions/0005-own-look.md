# 5. Own small set of styles instead of a component library

**Status:** accepted

**Decision:** The screens use plain HTML elements with one style sheet (`web/src/style.css`), the fonts IBM Plex Sans and JetBrains Mono, and Lucide icons.

**Why:** The agreed design has its own look. Bending a component library to it takes more code than the styles themselves. Native elements work with the keyboard and with screen readers, and the page allows no inline styles at all.

**Consequence:** Complex controls, such as a date picker or a large editable table, are not here. When a project needs them, compare with a library again.
