<!-- 이 저장소에서 고친 파일(2026-11-28, 03-decisions 13-14): 안내서 명령의 판을 1.0.2 로 고정하고(원본은 판을 적지 않고 최신판을 불렀다) 사용 통계를 끄는 DISABLE_TELEMETRY=1 을 붙였다. 그 밖의 글은 원본 그대로다. 원본: npm modern-web-guidance 1.0.2(Apache-2.0, 같은 폴더의 LICENSE). -->

# Responsive design

## Overall best practices

- Use `@container` queries to create component-driven responsive layouts that adapt to their parent container's size rather than the viewport. See `size-aware-styling` (via `DISABLE_TELEMETRY=1 npx -y modern-web-guidance@1.0.2 retrieve "size-aware-styling"`) for more details.
- Use dynamic viewport units (`dvh`, `dvw`) instead of `vh`/`vw` to prevent layout breakage when mobile browser UI elements (like address bars) appear or disappear.
- Use `aspect-ratio` for media elements (like `<img>` and `<video>`) to reserve space during loading and prevent Cumulative Layout Shift (CLS).

For the layout mechanics behind responsive UI (flexbox, grid, container query units, viewport units), see `css-layout` (via `DISABLE_TELEMETRY=1 npx -y modern-web-guidance@1.0.2 retrieve "css-layout"`).

## Responsive typography

- **DO** combine viewport-relative and font-relative units in `clamp()` for font sizes that scale with the viewport size while ensuring they stay within a desired range. For example, `clamp(2rem, 1rem + 5vw, 4rem)`. Adjust the proportion of viewport-relative and font-relative units to control how quickly the font-size changes. Use font-relative minimum and maximum values, and keep the maximum no more than 2.5 times the minimum. Viewport units don't grow when users zoom, so the text only grows once its minimum overtakes the viewport-based value; with a maximum no more than 2.5 times the minimum, browser zoom, which goes up to 500%, can still resize the text to 200% (WCAG 1.4.4 Resize Text requires text to resize up to 200% without loss of content or functionality).
- **DON'T** use `vw` alone for font-size without `clamp()`, as it can scale text too small or too large on extreme screens.

To scale type and spacing with the container instead of the viewport, see `fluid-scaling` (via `DISABLE_TELEMETRY=1 npx -y modern-web-guidance@1.0.2 retrieve "fluid-scaling"`).
