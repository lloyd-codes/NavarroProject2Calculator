(() => {
  'use strict';

  // Original canvas implementation for this static HTML calculator.
  const start = () => {
    const host = document.getElementById('wireframePanel');
    const canvas = document.getElementById('wireframeBall');
    if (!host || !canvas || typeof canvas.getContext !== 'function') return;

    const context = canvas.getContext('2d');
    if (!context) return;

    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.pointerEvents = 'auto';
    canvas.style.touchAction = 'pan-y';
    canvas.style.userSelect = 'none';

    const PHI = (1 + Math.sqrt(5)) / 2;
    const STRETCH = 1.28;
    const rawVertices = [
      [0, -1, -PHI], [0, -1, PHI], [0, 1, -PHI], [0, 1, PHI],
      [-1, -PHI, 0], [-1, PHI, 0], [1, -PHI, 0], [1, PHI, 0],
      [-PHI, 0, -1], [PHI, 0, -1], [-PHI, 0, 1], [PHI, 0, 1]
    ];
    const normalizer = Math.hypot(1, PHI);
    const unitVertices = rawVertices.map(([x, y, z]) => [
      x / normalizer,
      y / normalizer,
      z / normalizer
    ]);
    const vertices = unitVertices.map(([x, y, z]) => [x, y * STRETCH, z]);

    let edgeLength = Infinity;
    for (let i = 0; i < unitVertices.length; i += 1) {
      for (let j = i + 1; j < unitVertices.length; j += 1) {
        const a = unitVertices[i];
        const b = unitVertices[j];
        edgeLength = Math.min(edgeLength, Math.hypot(
          a[0] - b[0], a[1] - b[1], a[2] - b[2]
        ));
      }
    }

    const edges = [];
    for (let i = 0; i < unitVertices.length; i += 1) {
      for (let j = i + 1; j < unitVertices.length; j += 1) {
        const a = unitVertices[i];
        const b = unitVertices[j];
        const distance = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        if (Math.abs(distance - edgeLength) < 0.0001) edges.push([i, j]);
      }
    }

    let width = 0;
    let height = 0;
    let dpr = 1;
    let frameId = 0;
    let previousFrame = 0;
    let isInView = true;
    let isPageVisible = !document.hidden;
    let dragging = false;
    let activePointer = null;
    let lastPointerX = 0;
    let lastPointerY = 0;
    let lastPointerTime = 0;

    let rotationX = -0.28;
    let rotationY = 0.42;
    let rotationZ = -0.08;
    let spinX = 0;
    let spinY = 0;
    let spinZ = 0;
    let hoverX = 0;
    let hoverY = 0;
    let hoverTargetX = 0;
    let hoverTargetY = 0;

    let edgeColor = [67, 224, 255];
    let depthColor = [145, 101, 255];
    let vertexColor = [255, 201, 92];

    const reducedMotion = window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : { matches: false };

    const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
    const rgba = (color, alpha) =>
      `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${clamp(alpha, 0, 1)})`;
    const mix = (from, to, amount) => from.map((channel, index) =>
      Math.round(channel + (to[index] - channel) * amount)
    );

    const readRgb = (name, fallback) => {
      const value = getComputedStyle(host).getPropertyValue(name);
      const channels = value.match(/[\d.]+/g);
      if (!channels || channels.length < 3) return fallback;
      return channels.slice(0, 3).map(channel => clamp(Number(channel), 0, 255));
    };

    const readTheme = () => {
      edgeColor = readRgb('--wireframe-edge', [67, 224, 255]);
      depthColor = readRgb('--wireframe-depth', [145, 101, 255]);
      vertexColor = readRgb('--wireframe-vertex', [255, 201, 92]);
    };

    const rotate = ([x, y, z]) => {
      const angleX = rotationX + hoverX;
      const angleY = rotationY + hoverY;
      const cosX = Math.cos(angleX);
      const sinX = Math.sin(angleX);
      const cosY = Math.cos(angleY);
      const sinY = Math.sin(angleY);
      const cosZ = Math.cos(rotationZ);
      const sinZ = Math.sin(rotationZ);

      const y1 = y * cosX - z * sinX;
      const z1 = y * sinX + z * cosX;
      const x2 = x * cosY + z1 * sinY;
      const z2 = -x * sinY + z1 * cosY;

      return [
        x2 * cosZ - y1 * sinZ,
        x2 * sinZ + y1 * cosZ,
        z2
      ];
    };

    const draw = () => {
      if (!width || !height) return;
      context.clearRect(0, 0, width, height);

      const radius = Math.min(width, height) * 0.31;
      const cameraDistance = 4.4;
      const centerX = width / 2;
      const centerY = height / 2;
      const points = vertices.map(vertex => {
        const [x, y, z] = rotate(vertex);
        const perspective = cameraDistance / (cameraDistance - z);
        return {
          x: centerX + x * radius * perspective,
          y: centerY + y * radius * perspective,
          z,
          perspective
        };
      });

      const depths = points.map(point => point.z);
      const minDepth = Math.min(...depths);
      const depthRange = Math.max(Math.max(...depths) - minDepth, 0.001);
      const orderedEdges = edges.map(([from, to]) => ({
        from: points[from],
        to: points[to],
        depth: (points[from].z + points[to].z) / 2
      })).sort((a, b) => a.depth - b.depth);

      context.lineCap = 'round';
      orderedEdges.forEach(edge => {
        const depth = clamp((edge.depth - minDepth) / depthRange, 0, 1);
        const color = mix(depthColor, edgeColor, depth);
        context.beginPath();
        context.moveTo(edge.from.x, edge.from.y);
        context.lineTo(edge.to.x, edge.to.y);
        context.strokeStyle = rgba(color, 0.2 + depth * 0.7);
        context.lineWidth = 0.65 + depth * 1.35;
        context.shadowColor = rgba(color, 0.45 + depth * 0.35);
        context.shadowBlur = 3 + depth * 11;
        context.stroke();
      });

      points.slice().sort((a, b) => a.z - b.z).forEach(point => {
        const depth = clamp((point.z - minDepth) / depthRange, 0, 1);
        const dotRadius = (0.9 + depth * 1.25) * point.perspective;
        context.beginPath();
        context.arc(point.x, point.y, dotRadius, 0, Math.PI * 2);
        context.fillStyle = rgba(vertexColor, 0.35 + depth * 0.65);
        context.shadowColor = rgba(vertexColor, 0.75);
        context.shadowBlur = 4 + depth * 7;
        context.fill();
      });

      context.shadowBlur = 0;
    };

    const resize = () => {
      const bounds = host.getBoundingClientRect();
      const nextWidth = Math.max(0, bounds.width);
      const nextHeight = Math.max(0, bounds.height);
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      if (nextWidth === width && nextHeight === height && nextDpr === dpr) return;

      width = nextWidth;
      height = nextHeight;
      dpr = nextDpr;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    };

    const canAnimate = () => isPageVisible && isInView && !reducedMotion.matches;

    const animate = time => {
      frameId = 0;
      if (!canAnimate()) return;

      const elapsed = previousFrame ? Math.min(time - previousFrame, 34) : 16.67;
      previousFrame = time;
      const smoothing = 1 - Math.exp(-elapsed * 0.009);
      hoverX += (hoverTargetX - hoverX) * smoothing;
      hoverY += (hoverTargetY - hoverY) * smoothing;

      if (!dragging) {
        rotationX += elapsed * 0.00011 + spinX * elapsed;
        rotationY += elapsed * 0.00019 + spinY * elapsed;
        rotationZ += elapsed * 0.00007 + spinZ * elapsed;
        const friction = Math.pow(0.94, elapsed / 16.67);
        spinX *= friction;
        spinY *= friction;
        spinZ *= friction;
      }

      draw();
      frameId = window.requestAnimationFrame(animate);
    };

    const syncAnimation = () => {
      if (canAnimate()) {
        if (!frameId) {
          previousFrame = 0;
          frameId = window.requestAnimationFrame(animate);
        }
      } else {
        if (frameId) window.cancelAnimationFrame(frameId);
        frameId = 0;
        previousFrame = 0;
        draw();
      }
    };

    const setHoverTarget = event => {
      if (reducedMotion.matches || event.pointerType === 'touch') return;
      const bounds = canvas.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      const x = clamp((event.clientX - bounds.left) / bounds.width, 0, 1) * 2 - 1;
      const y = clamp((event.clientY - bounds.top) / bounds.height, 0, 1) * 2 - 1;
      hoverTargetX = y * 0.16;
      hoverTargetY = x * 0.2;
    };

    const resetPointer = () => {
      const pointer = activePointer;
      dragging = false;
      activePointer = null;
      if (pointer !== null && canvas.hasPointerCapture(pointer)) {
        canvas.releasePointerCapture(pointer);
      }
      spinX = 0;
      spinY = 0;
      spinZ = 0;
      hoverTargetX = 0;
      hoverTargetY = 0;
    };

    const finishDrag = event => {
      if (!dragging || event.pointerId !== activePointer) return;
      hoverTargetX = 0;
      hoverTargetY = 0;
      dragging = false;
      activePointer = null;
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
      if (reducedMotion.matches || event.type === 'pointercancel') {
        spinX = 0;
        spinY = 0;
        spinZ = 0;
        draw();
      }
    };

    canvas.addEventListener('pointerdown', event => {
      if (dragging) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      dragging = true;
      activePointer = event.pointerId;
      lastPointerX = event.clientX;
      lastPointerY = event.clientY;
      lastPointerTime = event.timeStamp;
      spinX = 0;
      spinY = 0;
      spinZ = 0;
      canvas.setPointerCapture(event.pointerId);
    });

    canvas.addEventListener('pointermove', event => {
      setHoverTarget(event);
      if (!dragging || event.pointerId !== activePointer) return;

      const deltaX = event.clientX - lastPointerX;
      const deltaY = event.clientY - lastPointerY;
      const elapsed = Math.max(event.timeStamp - lastPointerTime, 8);
      const moveX = deltaY * 0.007;
      const moveY = deltaX * 0.007;
      const moveZ = (deltaX - deltaY) * 0.0011;
      rotationX += moveX;
      rotationY += moveY;
      rotationZ += moveZ;
      spinX = clamp(spinX * 0.45 + (moveX / elapsed) * 0.55, -0.012, 0.012);
      spinY = clamp(spinY * 0.45 + (moveY / elapsed) * 0.55, -0.012, 0.012);
      spinZ = clamp(spinZ * 0.45 + (moveZ / elapsed) * 0.55, -0.004, 0.004);
      lastPointerX = event.clientX;
      lastPointerY = event.clientY;
      lastPointerTime = event.timeStamp;
      if (reducedMotion.matches) draw();
    });

    canvas.addEventListener('pointerup', finishDrag);
    canvas.addEventListener('pointercancel', finishDrag);
    canvas.addEventListener('lostpointercapture', () => {
      if (dragging) resetPointer();
    });
    window.addEventListener('blur', resetPointer);
    canvas.addEventListener('pointerleave', () => {
      if (dragging) return;
      hoverTargetX = 0;
      hoverTargetY = 0;
      if (reducedMotion.matches) {
        hoverX = 0;
        hoverY = 0;
        draw();
      }
    });

    document.addEventListener('visibilitychange', () => {
      isPageVisible = !document.hidden;
      if (!isPageVisible) resetPointer();
      syncAnimation();
    });

    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(resize).observe(host);
    }
    // Zoom and monitor changes can alter pixel density without resizing the host.
    window.addEventListener('resize', resize, { passive: true });

    if (typeof IntersectionObserver === 'function') {
      new IntersectionObserver(entries => {
        isInView = Boolean(entries[0] && entries[0].isIntersecting);
        syncAnimation();
      }, { threshold: 0.01 }).observe(host);
    }

    if (typeof MutationObserver === 'function') {
      new MutationObserver(() => {
        readTheme();
        draw();
      }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }

    const handleMotionChange = () => {
      spinX = 0;
      spinY = 0;
      spinZ = 0;
      hoverX = 0;
      hoverY = 0;
      hoverTargetX = 0;
      hoverTargetY = 0;
      syncAnimation();
    };
    if (typeof reducedMotion.addEventListener === 'function') {
      reducedMotion.addEventListener('change', handleMotionChange);
    } else if (typeof reducedMotion.addListener === 'function') {
      reducedMotion.addListener(handleMotionChange);
    }

    readTheme();
    resize();
    syncAnimation();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
