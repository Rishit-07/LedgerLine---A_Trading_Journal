export function mentorCameraMessage(error, required) {
 const unavailable = !error || ['NotFoundError','NotReadableError','AbortError','TypeError'].includes(error.name);
 if (!required) return unavailable ? 'Camera unavailable. You can upload a profile photo instead.'
  : 'Camera access wasn’t granted. You can upload a profile photo instead.';
 return unavailable ? 'The camera is unavailable. Close other apps using it or try another device. Your saved application stays available.'
  : 'Camera access is needed for the live verification photo. Allow camera access in your browser and retry. Your saved application stays available.';
}
