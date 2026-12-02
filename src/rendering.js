import * as T from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { FXAAShader } from "three/addons/shaders/FXAAShader.js";
import { Reflector } from "three/addons/objects/Reflector.js";
import { seededRandom } from "./core.js";

export const WEATHER = {
  sunset: { name: "Золотой час", rain: 0, wet: 0.12, hour: 18.7 },
  rain: { name: "После шторма", rain: 1, wet: 1, hour: 18.9 },
  night: { name: "Ночной город", rain: 0.35, wet: 0.85, hour: 22.3 },
};

export class CinematicRenderer {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    renderer.info.autoReset = false;
    this.scene = scene;
    this.camera = camera;
    this.quality = "medium";
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new T.Vector2(640, 360), 0.15, 0.45, 1.35);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.fxaa = new ShaderPass(FXAAShader);
    this.composer.addPass(this.fxaa);
    this.headlights = [];
    for (const side of [-1, 1]) {
      const light = new T.SpotLight("#fff2dc", 0, 105, 0.39, 0.65, 1.6);
      light.castShadow = false;
      this.scene.add(light, light.target);
      this.headlights.push({ light, side });
    }
    // One real planar reflection, restricted to the ocean boulevard and high
    // quality. It is blended by a world-space puddle mask, not advertised as SSR.
    const shader = {
      uniforms: {
        ...T.UniformsUtils.clone(Reflector.ReflectorShader.uniforms),
        wet: { value: 0 },
      },
      vertexShader: Reflector.ReflectorShader.vertexShader
        .replace("varying vec4 vUv;", "varying vec4 vUv; varying vec2 roadUV;")
        .replace("vUv = textureMatrix", "roadUV=uv; vUv = textureMatrix"),
      fragmentShader: `uniform sampler2D tDiffuse;uniform float wet;varying vec4 vUv;varying vec2 roadUV;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      void main(){vec2 p=roadUV*vec2(5.,100.);float mask=smoothstep(.1,.8,sin(p.x*2.+sin(p.y))*.5+.5);float edge=smoothstep(0.,.13,roadUV.x)*smoothstep(0.,.13,1.-roadUV.x);vec4 uv=vUv;uv.xy+=vec2(sin(p.y*9.),cos(p.x*9.))*.00012*uv.w;vec3 col=texture2DProj(tDiffuse,uv).rgb;gl_FragColor=vec4(col,wet*edge*(.07+mask*.28));}`,
    };
    this.puddles = new Reflector(new T.PlaneGeometry(22, 1470), {
      textureWidth: 512,
      textureHeight: 512,
      clipBias: 0.002,
      shader,
    });
    this.puddles.rotation.x = -Math.PI / 2;
    this.puddles.position.set(480, 0.016, 0);
    this.puddles.material.transparent = true;
    this.puddles.material.depthWrite = false;
    this.puddles.renderOrder = 1;
    scene.add(this.puddles);
    this.createRain();
  }
  async loadEnvironment() {
    const hdr = await new HDRLoader().loadAsync(
      "/assets/realism/venice-sunset.hdr",
    );
    const pmrem = new T.PMREMGenerator(this.renderer);
    this.environment = pmrem.fromEquirectangular(hdr);
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = 0.7;
    hdr.dispose();
    pmrem.dispose();
  }
  createRain() {
    const r = seededRandom(1024),
      positions = new Float32Array(1200 * 6);
    for (let i = 0; i < 1200; i++) {
      const x = (r() - 0.5) * 90,
        y = r() * 40,
        z = (r() - 0.5) * 90;
      positions.set([x, y, z, x + 0.1, y - 1.2, z - 0.05], i * 6);
    }
    this.rain = new T.LineSegments(
      new T.BufferGeometry().setAttribute(
        "position",
        new T.BufferAttribute(positions, 3),
      ),
      new T.LineBasicMaterial({
        color: "#c9d7e1",
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      }),
    );
    this.rain.frustumCulled = false;
    this.scene.add(this.rain);
  }
  resize(quality) {
    this.quality = quality;
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(innerWidth, innerHeight);
    const size = this.renderer.getDrawingBufferSize(new T.Vector2());
    this.fxaa.uniforms.resolution.value.set(1 / size.x, 1 / size.y);
    this.bloom.enabled = quality === "high";
  }
  update(dt, time, player, car, night, weather, lightsOn) {
    const preset = WEATHER[weather] || WEATHER.sunset;
    this.scene.environmentIntensity =
      (0.72 - night * 0.56) * (1 - preset.rain * 0.25);
    this.renderer.toneMappingExposure = 0.92 + night * 0.15;
    this.puddles.visible =
      this.quality === "high" &&
      preset.wet > 0.4 &&
      Math.abs(player.x - 480) < 130;
    this.puddles.material.uniforms.wet.value = preset.wet;
    this.rain.visible = preset.rain > 0;
    this.rain.material.opacity = preset.rain * 0.3;
    this.rain.position.set(player.x, 0, player.z);
    if (dt > 0 && preset.rain > 0) {
      const a = this.rain.geometry.attributes.position;
      for (let i = 0; i < a.count; i += 2) {
        let y = a.getY(i) - dt * 24;
        if (y < 0) y += 40;
        a.setY(i, y);
        a.setY(i + 1, y - 1.2);
      }
      a.needsUpdate = true;
    }
    const yaw = car?.yaw || player.yaw || 0;
    for (const { light, side } of this.headlights) {
      const active = !!car && (lightsOn || night > 0.2 || preset.rain > 0.5);
      light.intensity = active ? 48 : 0;
      light.position.set(
        player.x + Math.sin(yaw) * 2 + Math.cos(yaw) * side * 0.65,
        0.7,
        player.z + Math.cos(yaw) * 2 - Math.sin(yaw) * side * 0.65,
      );
      light.target.position.set(
        player.x + Math.sin(yaw) * 38 + Math.cos(yaw) * side * 1.2,
        0.15,
        player.z + Math.cos(yaw) * 38 - Math.sin(yaw) * side * 1.2,
      );
    }
    this.bloom.strength = 0.12 + night * 0.13;
  }
  render() {
    this.renderer.info.reset();
    if (this.quality === "low") this.renderer.render(this.scene, this.camera);
    else this.composer.render();
  }
}
