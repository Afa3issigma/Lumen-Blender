import * as T from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import type { RenderOptions } from "./studioCore";

// Reconstruct view positions from depth so the same pass works with either lens.
const fragmentShader = `
uniform sampler2D beauty,depthMap;
uniform mat4 projection,invProjection;
uniform vec2 pixel;
uniform float ao,reflection,fog,bloom,focus,aperture;
uniform bool ortho;
uniform vec3 haze;
uniform float volume;
uniform int lamps;
uniform vec4 centers[4],cones[4];
uniform vec3 radiance[4];
varying vec2 uv0;
vec3 unproject(vec2 uv,float z){
 vec4 v=invProjection*vec4(uv*2.-1.,z*2.-1.,1.);
 return v.xyz/v.w;
}
vec3 point(vec2 uv){return unproject(uv,texture2D(depthMap,uv).r);}
void main(){
 vec2 uv=uv0;
 vec4 base=texture2D(beauty,uv);
 float z=texture2D(depthMap,uv).r;
 vec3 p=unproject(uv,z);
 vec3 n=normalize(cross(dFdx(p),dFdy(p)));
 vec3 color=base.rgb;
 if(z<1.){
   float occ=0.;
   float coc=min(18.,abs(-p.z-focus)*aperture*50.);
   vec3 blur=color; float weight=1.;
   if(ao>0.||coc>.5){
    for(int i=0;i<16;i++){
     float t=float(i)+.5;
     vec2 dir=vec2(cos(t*2.4),sin(t*2.4))*sqrt(t/16.);
     vec3 diff=point(uv+dir*pixel*20.)-p;
     float dist=max(.0001,length(diff));
     occ+=max(0.,dot(n,diff)/dist-.08)*(1.-smoothstep(.01,.55,dist));
     if(coc>.5){vec4 f=texture2D(beauty,uv+dir*pixel*coc);blur+=f.rgb*f.a;weight+=f.a;}
    }
   }
   color=blur/weight*(1.-clamp(ao*occ*.16,0.,.85));
   if(reflection>0.){
    vec3 eye=ortho?vec3(0.,0.,-1.):normalize(p);
    vec3 ray=reflect(eye,n);
    vec3 q=p+n*.02;
    for(int i=0;i<42;i++){
     float stepSize=.025+.006*float(i);
     q+=ray*stepSize;
     vec4 clip=projection*vec4(q,1.);
     vec2 at=clip.xy/clip.w*.5+.5;
     if(q.z>=-.01||any(lessThan(at,vec2(0.)))||any(greaterThan(at,vec2(1.))))break;
     float dz=point(at).z-q.z;
     if(dz>0.&&dz<stepSize*1.6){
      vec2 edge=min(at,1.-at);
      float fade=smoothstep(0.,.1,min(edge.x,edge.y));
      color=mix(color,texture2D(beauty,at).rgb,reflection*fade*(.25+.75*pow(1.-abs(dot(eye,n)),3.)));
      break;
     }
    }
   }
   color=mix(color,haze,1.-exp(-fog*length(p)));
 }
 if(bloom>0.){
   vec3 glow=vec3(0.);
   for(int i=0;i<24;i++){
     float t=float(i)+.5;
     vec3 tap=texture2D(beauty,uv+pixel*vec2(cos(t*2.4),sin(t*2.4))*t).rgb;
     glow+=max(tap-vec3(1.),vec3(0.));
   }
   color+=bloom*glow/24.;
 }
 if(volume>0.&&lamps>0){
   vec3 origin=ortho?vec3(p.xy,0.):vec3(0.);
   vec3 ray=normalize(p-origin);
   float stride=min(length(p-origin),40.)/40.;
   vec3 scatter=vec3(0.);
   for(int i=0;i<40;i++){
     float t=(float(i)+.5)*stride;
     vec3 at=origin+ray*t;
     for(int j=0;j<4;j++){
       if(j>=lamps)break;
       vec3 delta=at-centers[j].xyz;
       float d=max(.01,length(delta));
       float cone=cones[j].w< -1.?1.:smoothstep(cones[j].w,cones[j].w+.04,dot(delta/d,cones[j].xyz));
       float falloff=1.-smoothstep(centers[j].w*.7,centers[j].w,d);
       scatter+=radiance[j]*cone*falloff*exp(-volume*(t+d))*stride/(.25+d*d);
     }
   }
   color+=volume*scatter;
 }
 gl_FragColor=vec4(max(color,vec3(0.)),base.a);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}
`;
export function studioPass(r: T.WebGLRenderer, c: RenderOptions) {
  const { width: w, height: h } = c;
  const target = new T.WebGLRenderTarget(w, h, {
    type: r.extensions.has("EXT_color_buffer_float") ? T.HalfFloatType : T.UnsignedByteType,
    depthTexture: new T.DepthTexture(w, h),
  });
  const shader = new T.ShaderMaterial({
    vertexShader: "varying vec2 uv0; void main(){uv0=uv; gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      beauty: { value: target.texture },
      depthMap: { value: target.depthTexture },
      pixel: { value: new T.Vector2(1 / w, 1 / h) },
      projection: { value: new T.Matrix4() },
      invProjection: { value: new T.Matrix4() },
      volume: { value: c.volume },
      lamps: { value: 0 },
      centers: { value: Array.from({ length: 4 }, () => new T.Vector4()) },
      cones: { value: Array.from({ length: 4 }, () => new T.Vector4()) },
      radiance: { value: Array.from({ length: 4 }, () => new T.Color()) },
      ao: { value: c.ao },
      reflection: { value: c.reflection },
      fog: { value: c.fog },
      bloom: { value: c.bloom },
      focus: { value: 8 },
      aperture: { value: 0 },
      ortho: { value: c.orthographic },
      haze: { value: new T.Color(c.background) },
    },
  });
  const quad = new FullScreenQuad(shader);
  return {
    render(scene: T.Scene, cam: T.Camera, focus: number, aperture: number) {
      shader.uniforms.ortho.value = cam instanceof T.OrthographicCamera;
      let count = 0;
      if (c.volume > 0)
        for (const light of scene.children) {
          if (!(light instanceof T.PointLight || light instanceof T.SpotLight)) continue;
          const pos = light.position.clone().applyMatrix4(cam.matrixWorldInverse);
          shader.uniforms.centers.value[count].set(pos.x, pos.y, pos.z, light.distance || 40);
          const cone = shader.uniforms.cones.value[count];
          if (light instanceof T.SpotLight) {
            const axis = light.target.position.clone().sub(light.position).transformDirection(cam.matrixWorldInverse);
            cone.set(axis.x, axis.y, axis.z, Math.cos(light.angle));
          } else cone.set(0, 0, 0, -2);
          shader.uniforms.radiance.value[count].copy(light.color).multiplyScalar(light.intensity);
          if (++count === 4) break;
        }
      shader.uniforms.lamps.value = count;
      shader.uniforms.projection.value.copy(cam.projectionMatrix);
      shader.uniforms.invProjection.value.copy(cam.projectionMatrixInverse);
      shader.uniforms.focus.value = focus;
      shader.uniforms.aperture.value = c.dof ? aperture : 0;
      r.setRenderTarget(target);
      r.render(scene, cam);
      r.setRenderTarget(null);
      quad.render(r);
    },
    dispose() {
      quad.dispose();
      shader.dispose();
      target.dispose();
    },
  };
}
