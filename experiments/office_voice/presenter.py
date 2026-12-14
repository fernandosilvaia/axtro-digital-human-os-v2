"""In-memory photo presenter. Adapted from Ampixa Avatar.speak, see AMPIXA-NOTICE."""
import asyncio
from concurrent.futures import ProcessPoolExecutor

import numpy as np


class _Renderer:
    """One approved still per instance. Called serially, no audio/video file I/O."""
    def __init__(self, path):
        import cv2
        from ampixa_talkinghead import Avatar
        from ampixa_talkinghead.avatar import renderers
        from ampixa_talkinghead._compositor import PutBack
        self.avatar = a = Avatar(str(path))
        if not a.info["is_image_flag"] or a.network_backend != "onnx":
            raise ValueError("Approved still and ONNX required")
        self.put = PutBack()
        self.render, _ = renderers.create(a.renderer_choice)
        self.base = a.info["img_rgb_lst"][0]
        # Use a diffuse extension of the same background, never stretch the face.
        self.back = cv2.resize(cv2.GaussianBlur(cv2.resize(self.base, (96, 54)), (31, 31), 0),
                               (960, 540)) // 2
        self.idle = self._compose(self.base)
        self._frame(self._plan(bytes(48000)), 0)

    def _compose(self, rgb):
        import cv2
        image = self.back.copy()
        h, w = rgb.shape[:2]
        ratio = min(960/w, 540/h)
        x, y = round(w*ratio), round(h*ratio)
        left, top = (960-x)//2, (540-y)//2
        image[top:top+y, left:left+x] = cv2.resize(rgb, (x, y))
        return cv2.cvtColor(image, cv2.COLOR_RGB2RGBA).tobytes()

    def _plan(self, pcm):
        from scipy.signal import resample_poly
        from ampixa_talkinghead.avatar import _emotion, MotionStitch
        from ampixa_talkinghead.onnx_runtime import OneStepMotion
        if not 0 < len(pcm) <= 48000*45 or len(pcm) % 2:
            raise ValueError("Invalid PCM")
        a = self.avatar
        kw, info = a.kw, a.info
        n = (len(pcm)+1919)//1920
        wav = resample_poly(np.frombuffer(pcm, "<i2").astype("float32") / 32768, 2, 3)
        rng = np.random.default_rng(1)
        networks = a._onnx_networks()
        a._motion = OneStepMotion(networks, lambda: rng.standard_normal((1,80,265), dtype=np.float32))
        motion = a._motion_seq(a._audio_features(wav, n), _emotion(None, kw["emo"]))
        stitch = MotionStitch(networks.stitch)
        source = info["x_s_info_lst"][0]
        stitch.setup(**{k: kw[k] for k in ("N_d", "use_d_keys", "relative_d", "drive_eye",
                     "delta_eye_arr", "delta_eye_open_n", "fade_type", "flag_stitching", "ch_info")},
                     fade_out_keys=tuple(kw["fade_out_keys"]), is_image_flag=True,
                     x_s_info=source, d0=None, overall_ctrl_info={**kw["overall_ctrl_info"], "pose_gain": .72})
        stitch.set_Nd(n)
        return [stitch(source, frame) for frame in motion[:n]]

    def _rest(self, index):
        # Keep the original expression. Drive only pose and eyelids in keypoint space.
        if not hasattr(self, "rest_plan"):
            from ampixa_talkinghead.avatar import MotionStitch
            kw = self.avatar.kw
            source = self.avatar.info["x_s_info_lst"][0]
            stitch = MotionStitch(self.avatar._onnx_networks().stitch)
            stitch.setup(N_d=180, relative_d=True, drive_eye=True,
                         delta_eye_arr=kw["delta_eye_arr"], delta_eye_open_n=[46, 78, 20],
                         flag_stitching=kw["flag_stitching"], is_image_flag=True,
                         x_s_info=source, use_d_keys=kw["use_d_keys"])
            self.rest_plan = [
                stitch(source, source, delta_pitch=.42*np.sin(2*t), delta_yaw=.72*np.sin(t))
                for t in np.linspace(0, 2*np.pi, 180, endpoint=False)
            ]
        return self._frame(self.rest_plan, index % len(self.rest_plan))

    def _frame(self, plan, index):
        info = self.avatar.info
        src, dst = plan[min(len(plan)-1, index)]
        rendered = self.render([info["f_s_lst"][0]], src.astype(np.float32), dst.astype(np.float32))[0]
        return self._compose(self.put(self.base, self.put.to_hwc(rendered), info["M_c2o_lst"][0]))


# Ampixa changes process-wide ONNX thread settings, incompatible with Silero.
def _initialize(path):
    global _model
    _model = _Renderer(path)


def _idle():
    return _model.idle


def _rest(index):
    return _model._rest(index)


def _plan(pcm):
    return _model._plan(pcm)


def _render(plan, index):
    return _model._frame(plan, index)


def _video(raw):
    from livekit import rtc
    return rtc.VideoFrame(960, 540, rtc.VideoBufferType.RGBA, raw)


class Presenter:
    def __init__(self, path):
        import multiprocessing
        self.pool = ProcessPoolExecutor(1, mp_context=multiprocessing.get_context("spawn"),
                                        initializer=_initialize, initargs=(path,))
        try:
            self.idle = _video(self.pool.submit(_idle).result(timeout=70))
        except BaseException:
            self.close()
            raise

    async def plan(self, pcm):
        async with asyncio.timeout(3):
            return await asyncio.get_running_loop().run_in_executor(self.pool, _plan, pcm)

    async def rest(self, index):
        async with asyncio.timeout(.65):
            raw = await asyncio.get_running_loop().run_in_executor(self.pool, _rest, index)
            return _video(raw)

    async def frame(self, plan, index):
        async with asyncio.timeout(.45):
            raw = await asyncio.get_running_loop().run_in_executor(self.pool, _render, [plan[min(index, len(plan)-1)]], 0)
            return _video(raw)

    def close(self):
        self.pool.shutdown(wait=False, cancel_futures=True)
