
"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

type RockDefinition = {
  path: string;
  position: THREE.Vector3;
  scale: number;
  rotation: THREE.Euler;
};

const ROCK_DEFINITIONS: RockDefinition[] = [
  {
    path: "/welcome/3d/optimized/rock-01.glb",
    position: new THREE.Vector3(-2.95, 1.05, 0.65),
    scale: 0.64,
    rotation: new THREE.Euler(0.4, 0.8, 0.3),
  },
  {
    path: "/welcome/3d/optimized/rock-02.glb",
    position: new THREE.Vector3(2.85, 1.35, -0.3),
    scale: 0.72,
    rotation: new THREE.Euler(0.5, 1.2, -0.4),
  },
  {
    path: "/welcome/3d/optimized/moss-01.glb",
    position: new THREE.Vector3(2.75, -1.45, 0.9),
    scale: 0.48,
    rotation: new THREE.Euler(0.3, 0.5, 0.7),
  },
];

function disposeModel(root: THREE.Object3D) {
  const textures = new Set<THREE.Texture>();
  const materials = new Set<THREE.Material>();
  const geometries = new Set<THREE.BufferGeometry>();

  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;

    geometries.add(child.geometry);

    const meshMaterials = Array.isArray(child.material)
      ? child.material
      : [child.material];

    meshMaterials.forEach((material) => {
      materials.add(material);

      Object.values(material).forEach((value) => {
        if (value instanceof THREE.Texture) {
          textures.add(value);
        }
      });
    });
  });

  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => material.dispose());
  textures.forEach((texture) => texture.dispose());
}

export function WelcomeScene() {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const sceneContainer: HTMLDivElement = container;
    let disposed = false;
    let pointerFrame = 0;
    let pageVisible = !document.hidden;
    let sceneVisible = true;

    const MAX_TILT_X = 0.035;
    const MAX_TILT_Y = 0.045;

    // --------------------------------------------------
    // SCENE
    // --------------------------------------------------

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(
      38,
      container.clientWidth / Math.max(container.clientHeight, 1),
      0.1,
      100
    );

    camera.position.set(0, 0, 9.5);

    // All visual elements are grouped so they lean together.
    const visualGroup = new THREE.Group();
    scene.add(visualGroup);

    // --------------------------------------------------
    // RENDERER
    // --------------------------------------------------

    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: false,
      powerPreference: "low-power",
      stencil: false,
      depth: true,
      preserveDrawingBuffer: false,
    });

    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, 1)
    );

    renderer.setSize(
      container.clientWidth,
      container.clientHeight,
      false
    );

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";

    container.appendChild(renderer.domElement);

    // --------------------------------------------------
    // LIGHTING
    // --------------------------------------------------

    scene.add(
      new THREE.HemisphereLight(
        0xc0d3b2,
        0x15271e,
        1.5
      )
    );

    const earthLight = new THREE.DirectionalLight(
      0xe5e6bf,
      2.5
    );

    earthLight.position.set(-4, 3, 6);
    scene.add(earthLight);

    // --------------------------------------------------
    // EARTH
    // --------------------------------------------------

    const earthGroup = new THREE.Group();
    visualGroup.add(earthGroup);

    const earthGeometry = new THREE.SphereGeometry(
      2.15,
      64,
      64
    );

    const earthMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.94,
      metalness: 0,
    });

    const earth = new THREE.Mesh(
      earthGeometry,
      earthMaterial
    );

    earth.rotation.y = -0.35;
    earthGroup.add(earth);

    let earthTexture: THREE.Texture | null = null;

    const textureLoader = new THREE.TextureLoader();

    textureLoader.load(
      "/welcome/3d/earth-land.jpg",
      (texture) => {
        if (disposed) {
          texture.dispose();
          return;
        }

        earthTexture = texture;
        texture.colorSpace = THREE.SRGBColorSpace;

        texture.anisotropy = Math.min(
          renderer.capabilities.getMaxAnisotropy(),
          2
        );

        earthMaterial.map = texture;
        earthMaterial.needsUpdate = true;

        renderScene();
      },
      undefined,
      (error) => {
        console.error("Earth texture failed to load:", error);
      }
    );

    // --------------------------------------------------
    // STATIC LATITUDE DETAILS
    // --------------------------------------------------

    // Subtle scientific reference lines around the Earth.
    // These are decorative and do not replace the Earth texture.

    const latitudeMaterial = new THREE.MeshBasicMaterial({
      color: 0x9cba91,
      transparent: true,
      opacity: 0.13,
      depthWrite: false,
    });

    const latitudeRings: THREE.Mesh[] = [];

    function createLatitudeRing(latitude: number) {
      const radius = 2.155 * Math.cos(latitude);
      const y = 2.155 * Math.sin(latitude);

      const geometry = new THREE.TorusGeometry(
        radius,
        0.0025,
        4,
        96
      );

      const ring = new THREE.Mesh(
        geometry,
        latitudeMaterial
      );

      ring.rotation.x = Math.PI / 2;
      ring.position.y = y;
      ring.renderOrder = 2;

      earthGroup.add(ring);
      latitudeRings.push(ring);
    }

    createLatitudeRing(-0.75);
    createLatitudeRing(-0.38);
    createLatitudeRing(0.38);
    createLatitudeRing(0.75);

    // --------------------------------------------------
    // ATMOSPHERIC RIM
    // --------------------------------------------------

    const atmosphereGeometry = new THREE.SphereGeometry(
      2.22,
      48,
      48
    );

    const atmosphereMaterial = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.BackSide,
      depthWrite: false,

      uniforms: {
        glowColor: {
          value: new THREE.Color(0x398d69),
        },
      },

      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPosition;

        void main() {
          vNormal = normalize(normalMatrix * normal);

          vec4 mvPosition =
            modelViewMatrix * vec4(position, 1.0);

          vViewPosition = -mvPosition.xyz;

          gl_Position =
            projectionMatrix * mvPosition;
        }
      `,

      fragmentShader: `
        uniform vec3 glowColor;

        varying vec3 vNormal;
        varying vec3 vViewPosition;

        void main() {
          vec3 viewDirection =
            normalize(vViewPosition);

          float intensity = pow(
            1.0 - max(
              dot(normalize(vNormal), viewDirection),
              0.0
            ),
            2.8
          );

          gl_FragColor = vec4(
            glowColor,
            intensity * 0.38
          );
        }
      `,
    });

    const atmosphere = new THREE.Mesh(
      atmosphereGeometry,
      atmosphereMaterial
    );

    earthGroup.add(atmosphere);

    // --------------------------------------------------
    // STATIC ORBITAL RINGS
    // --------------------------------------------------

    const ringGroup = new THREE.Group();
    visualGroup.add(ringGroup);

    function createRing(
      radius: number,
      tube: number,
      color: number,
      opacity: number,
      rotation: THREE.Euler
    ) {
      const geometry = new THREE.TorusGeometry(
        radius,
        tube,
        6,
        128
      );

      const material = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
      });

      const ring = new THREE.Mesh(geometry, material);
      ring.rotation.copy(rotation);

      ringGroup.add(ring);
    }

    createRing(
      2.8,
      0.009,
      0x4bb99a,
      0.36,
      new THREE.Euler(1.12, 0.2, -0.25)
    );

    createRing(
      3.05,
      0.006,
      0xb39b52,
      0.24,
      new THREE.Euler(0.9, -0.4, 0.35)
    );

    // Additional faint outer reference ring.
    createRing(
      3.55,
      0.003,
      0x55977d,
      0.16,
      new THREE.Euler(1.35, 0.1, 0.15)
    );

    // --------------------------------------------------
    // STATIC ENVIRONMENTAL PARTICLES
    // --------------------------------------------------

    const particleCount = 48;

    const particlePositions = new Float32Array(
      particleCount * 3
    );

    for (let i = 0; i < particleCount; i++) {
      const radius = 3.25 + Math.random() * 2.0;
      const angle = Math.random() * Math.PI * 2;
      const vertical = (Math.random() - 0.5) * 5.5;

      particlePositions[i * 3] =
        Math.cos(angle) * radius;

      particlePositions[i * 3 + 1] = vertical;

      particlePositions[i * 3 + 2] =
        Math.sin(angle) * radius - 0.5;
    }

    const particleGeometry = new THREE.BufferGeometry();

    particleGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(particlePositions, 3)
    );

    const particleMaterial = new THREE.PointsMaterial({
      color: 0x8caf91,
      size: 0.018,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      sizeAttenuation: true,
    });

    const particles = new THREE.Points(
      particleGeometry,
      particleMaterial
    );

    visualGroup.add(particles);

    // --------------------------------------------------
    // STATIC DATA MARKERS
    // --------------------------------------------------

    const markerPositions = [
      new THREE.Vector3(-3.55, 1.75, 0.1),
      new THREE.Vector3(3.45, -0.9, 0.25),
      new THREE.Vector3(-2.9, -2.0, 0.5),
      new THREE.Vector3(2.0, 2.5, -0.2),
    ];

    const markerGeometry = new THREE.SphereGeometry(
      0.025,
      8,
      8
    );

    const markerMaterial = new THREE.MeshBasicMaterial({
      color: 0xc1a765,
      transparent: true,
      opacity: 0.75,
    });

    const markerGroup = new THREE.Group();
    visualGroup.add(markerGroup);

    markerPositions.forEach((position) => {
      const marker = new THREE.Mesh(
        markerGeometry,
        markerMaterial
      );

      marker.position.copy(position);
      markerGroup.add(marker);
    });

    // --------------------------------------------------
    // STATIC GEO-DATA CONNECTORS
    // --------------------------------------------------

    const connectorMaterial = new THREE.LineBasicMaterial({
      color: 0x68a58a,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });

    const connectorGroup = new THREE.Group();
    visualGroup.add(connectorGroup);

    function createConnector(
      start: THREE.Vector3,
      end: THREE.Vector3
    ) {
      const geometry = new THREE.BufferGeometry().setFromPoints([
        start,
        end,
      ]);

      const line = new THREE.Line(
        geometry,
        connectorMaterial
      );

      connectorGroup.add(line);
    }

    createConnector(
      new THREE.Vector3(-3.55, 1.75, 0.1),
      new THREE.Vector3(-4.0, 2.15, 0.1)
    );

    createConnector(
      new THREE.Vector3(3.45, -0.9, 0.25),
      new THREE.Vector3(4.0, -1.25, 0.25)
    );

    createConnector(
      new THREE.Vector3(-2.9, -2.0, 0.5),
      new THREE.Vector3(-3.6, -2.4, 0.5)
    );

    // --------------------------------------------------
    // RENDER
    // --------------------------------------------------

    function renderScene() {
      if (disposed || !pageVisible || !sceneVisible) return;

      renderer.render(scene, camera);
    }

    // --------------------------------------------------
    // GLTF LOADING
    // --------------------------------------------------

    const gltfLoader = new GLTFLoader();

    gltfLoader.setMeshoptDecoder(MeshoptDecoder);

    const loadedModels: THREE.Group[] = [];

    async function loadRockModels() {
      for (const definition of ROCK_DEFINITIONS) {
        if (disposed) return;

        try {
          console.info(`Loading: ${definition.path}`);

          const gltf = await gltfLoader.loadAsync(
            definition.path
          );

          if (disposed) {
            disposeModel(gltf.scene);
            return;
          }

          const model = gltf.scene;

          model.updateMatrixWorld(true);

          const bounds = new THREE.Box3().setFromObject(
            model
          );

          const center = bounds.getCenter(
            new THREE.Vector3()
          );

          const size = bounds.getSize(
            new THREE.Vector3()
          );

          const largestDimension = Math.max(
            size.x,
            size.y,
            size.z,
            0.001
          );

          const wrapper = new THREE.Group();

          model.position.sub(center);

          const normalizationScale =
            1.5 / largestDimension;

          wrapper.scale.setScalar(
            normalizationScale * definition.scale
          );

          wrapper.position.copy(definition.position);
          wrapper.rotation.copy(definition.rotation);

          wrapper.add(model);

          model.traverse((child) => {
            if (!(child instanceof THREE.Mesh)) return;

            child.castShadow = false;
            child.receiveShadow = false;

            const materials = Array.isArray(child.material)
              ? child.material
              : [child.material];

            materials.forEach((material) => {
              Object.values(material).forEach((value) => {
                if (value instanceof THREE.Texture) {
                  value.anisotropy = Math.min(
                    value.anisotropy || 1,
                    2
                  );
                }
              });
            });
          });

          visualGroup.add(wrapper);
          loadedModels.push(wrapper);

          renderScene();

          // Yield between model loads.
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, 250);
          });
        } catch (error) {
          console.error(
            `Failed to load ${definition.path}:`,
            error
          );
        }
      }

      renderScene();
    }

    void loadRockModels();

    // --------------------------------------------------
    // MOUSE INTERACTION
    // --------------------------------------------------

    function handlePointerMove(event: PointerEvent) {
      if (disposed || !pageVisible || !sceneVisible) return;

      // Ignore touch movement.
      if (event.pointerType === "touch") return;

      const rect = sceneContainer.getBoundingClientRect();

      if (!rect.width || !rect.height) return;

      const normalizedX =
        ((event.clientX - rect.left) / rect.width) * 2 - 1;

      const normalizedY =
        ((event.clientY - rect.top) / rect.height) * 2 - 1;

      const isInside =
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom;

      if (pointerFrame) {
        cancelAnimationFrame(pointerFrame);
      }

      pointerFrame = requestAnimationFrame(() => {
        pointerFrame = 0;

        if (disposed) return;

        if (!isInside) {
          visualGroup.rotation.set(0, 0, 0);
        } else {
          // Very subtle lean towards mouse direction.
          visualGroup.rotation.x =
            -normalizedY * MAX_TILT_X;

          visualGroup.rotation.y =
            normalizedX * MAX_TILT_Y;
        }

        renderScene();
      });
    }

    function resetPointer() {
      if (disposed) return;

      if (pointerFrame) {
        cancelAnimationFrame(pointerFrame);
        pointerFrame = 0;
      }

      visualGroup.rotation.set(0, 0, 0);
      renderScene();
    }

    window.addEventListener(
      "pointermove",
      handlePointerMove,
      { passive: true }
    );

    window.addEventListener(
      "blur",
      resetPointer
    );

    // --------------------------------------------------
    // PAGE VISIBILITY
    // --------------------------------------------------

    function handleVisibilityChange() {
      pageVisible = !document.hidden;

      if (pageVisible) {
        renderScene();
      }
    }

    document.addEventListener(
      "visibilitychange",
      handleVisibilityChange
    );

    // --------------------------------------------------
    // VIEWPORT VISIBILITY
    // --------------------------------------------------

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];

        if (!entry) return;

        sceneVisible = entry.isIntersecting;

        if (sceneVisible) {
          renderScene();
        }
      },
      { threshold: 0.01 }
    );

    intersectionObserver.observe(container);

    // --------------------------------------------------
    // RESIZING
    // --------------------------------------------------

    const resizeObserver = new ResizeObserver(() => {
      if (disposed) return;

      const width = container.clientWidth;
      const height = container.clientHeight;

      if (!width || !height) return;

      camera.aspect = width / height;
      camera.updateProjectionMatrix();

      renderer.setSize(width, height, false);

      renderScene();
    });

    resizeObserver.observe(container);

    // Initial render.
    renderScene();

    // --------------------------------------------------
    // CLEANUP
    // --------------------------------------------------

    return () => {
      disposed = true;

      if (pointerFrame) {
        cancelAnimationFrame(pointerFrame);
      }

      window.removeEventListener(
        "pointermove",
        handlePointerMove
      );

      window.removeEventListener(
        "blur",
        resetPointer
      );

      document.removeEventListener(
        "visibilitychange",
        handleVisibilityChange
      );

      intersectionObserver.disconnect();
      resizeObserver.disconnect();

      loadedModels.forEach((model) => {
        disposeModel(model);
      });

      if (earthTexture) {
        earthTexture.dispose();
        earthTexture = null;
      }

      earthGeometry.dispose();
      earthMaterial.dispose();

      latitudeRings.forEach((ring) => {
        ring.geometry.dispose();
      });

      latitudeMaterial.dispose();

      atmosphereGeometry.dispose();
      atmosphereMaterial.dispose();

      particleGeometry.dispose();
      particleMaterial.dispose();

      markerGeometry.dispose();
      markerMaterial.dispose();

      connectorGroup.traverse((object) => {
        if (object instanceof THREE.Line) {
          object.geometry.dispose();
        }
      });

      connectorMaterial.dispose();

      ringGroup.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;

        object.geometry.dispose();

        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];

        materials.forEach((material) => {
          material.dispose();
        });
      });

      renderer.dispose();

      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        overflow: "hidden",
        pointerEvents: "none",
        zIndex: 0,
      }}
    />
  );
}
