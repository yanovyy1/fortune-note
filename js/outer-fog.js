import * as T from 'three';
import {hash} from './sculpt.mjs?v=20261226b';
import {openWater} from './resin.js?v=20261227m';

// Integrate the mist on the main camera's rays only. The mirror and the
// seafloor captures stay clear, as do the HTML markers above the canvas.
export function createOuterFog(camera,worldSize,sea) {
  const size=48;
  const values=new Uint8Array(size**3);
  for(let i=0;i<values.length;i++) values[i]=hash(i%size,Math.floor(i/size))*256;
  const field=new T.Data3DTexture(values,size,size,size);
  field.format=T.RedFormat;
  field.wrapS=field.wrapT=field.wrapR=T.RepeatWrapping;
  field.minFilter=field.magFilter=T.LinearFilter;
  field.needsUpdate=true;

  const uniforms={
    fogField:{value:field},
    fogTime:{value:0},
    fogView:{value:camera.matrixWorld},
    fogProjection:{value:camera.projectionMatrixInverse},
    fogScale:{value:10/worldSize},
    seaLevel:{value:sea},
  };
  return {
    uniforms,
    advance(dt) { uniforms.fogTime.value+=dt; },
    fragment: /* glsl */ `
      ${openWater}
      uniform highp sampler3D fogField;
      uniform mat4 fogView, fogProjection;
      uniform float fogTime, fogScale, seaLevel;

      vec3 outerFog(vec4 imageColor, vec2 uv, float depthSample) {
        // Work in a ten-unit world and stop at the nearest visible surface.
        vec4 view=fogProjection*vec4(uv*2.-1.,depthSample*2.-1.,1.);
        vec3 delta=mat3(fogView)*(view.xyz/view.w)*fogScale;
        vec3 origin=(fogView[3].xyz-vec3(0.,seaLevel,0.))*fogScale;
        vec3 ray=normalize(delta);
        float down=max(.001,-ray.y);
        float entry=max(0.,(origin.y-2.45)/down);
        float exitAt=min(length(delta),origin.y/down);
        vec3 a=origin+entry*ray;
        vec3 b=origin+exitAt*ray;

        // A ray wholly inside the clear central cylinder needs no samples.
        if(exitAt<=entry || max(length(a.xz),length(b.xz))<5.) return imageColor.rgb;

        // Include the diffuse sky reflected by calm water, without glints.
        float overview=atlasView(fogView[3].y);
        vec3 inner=mix(deepWater(overview),vec3(.042,.091,.16)*skyStrength(overview),.038*.89);
        const vec3 outer=vec3(.0105,.0175,.0285);
        vec3 background=imageColor.rgb+outer*(1.-imageColor.a);

        vec3 drift=fogTime*vec3(.008,.0009,.003);
        float reach=length(b.xz);
        float stepLength=(exitAt-entry)/16.;
        float transmission=1.;
        vec3 scatter=vec3(0.);
        for(int i=0;i<16;i++) {
          vec3 pos=mix(a,b,(float(i)+.5)/16.);
          float h=max(pos.y,0.);
          float radius=length(pos.xz);
          // The upper layers recede from the coast. At low angles the
          // camera can pass below the top of the bank and into the mist.
          float edge=radius-.74*h;
          if(edge<5.) continue;
          vec3 p=pos*vec3(1.36,1.6,1.36)+drift;
          float n=textureLod(fogField,p/48.,0.).r-.5;
          n+=.32*(textureLod(fogField,(p.zxy*2.75-drift)/48.,0.).r-.5);
          float density=smoothstep(5.12,6.98,edge+.16*n)
                       *(1.-smoothstep(1.05,2.45,h))*(1.+.17*n);
          float absorb=1.-exp(-4.4*density*stepLength);
          // Widen the gradient across the extra sea seen from above.
          // Follow the rectangular pan limits rather than the round bank.
          float extent=mix(radius,reach,.42)-.18*h;
          float side=max(abs(pos.x),abs(pos.z));
          extent=mix(extent,side,.65*overview);
          float lift=smoothstep(5.5+.45*overview,7.75+2.25*overview,extent+.48*n);
          float light=mix(1.,.90+.18*smoothstep(.15,2.35,h)+.34*n,lift);
          scatter+=transmission*absorb*mix(inner,outer,lift)*light;
          transmission*=1.-absorb;
          if(transmission<.002) break;
        }
        // Sub-level, stationary dither keeps the dark gradient free of bands.
        float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
        return background*transmission+scatter+.001*noise*(1.-transmission);
      }
    `,
  };
}
