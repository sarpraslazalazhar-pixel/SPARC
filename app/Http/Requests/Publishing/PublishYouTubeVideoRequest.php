<?php

namespace App\Http\Requests\Publishing;

use App\Policies\TeamPolicy;
use App\Rules\SafeExternalUrl;
use Illuminate\Foundation\Http\FormRequest;

class PublishYouTubeVideoRequest extends FormRequest
{
    public function authorize(): bool
    {
        $user = $this->user();

        return $user !== null && TeamPolicy::userHasPermission($user, 'publishing.manage');
    }

    /**
     * @return array<string, array<int, mixed>>
     */
    public function rules(): array
    {
        return [
            'publication_id' => ['nullable', 'string', 'max:100'],
            'content_item_id' => ['nullable', 'string', 'max:100'],
            'video_type' => ['required', 'string', 'in:VIDEO,SHORTS'],
            'title' => ['required', 'string', 'min:2', 'max:100'],
            'description' => ['nullable', 'string', 'max:5000'],
            'tags' => ['nullable'],
            'category_id' => ['nullable', 'string', 'max:20'],
            'privacy_status' => ['required', 'string', 'in:public,unlisted,private'],
            'made_for_kids' => ['nullable', 'boolean'],
            'playlist_id' => ['nullable', 'string', 'max:100'],
            'publish_mode' => ['required', 'string', 'in:immediate,scheduled'],
            'scheduled_at' => ['required_if:publish_mode,scheduled', 'nullable', 'date'],
            'video_file' => ['nullable', 'file', 'mimes:mp4,mov,webm,avi,mkv', 'max:524288'],
            'video_url' => ['nullable', 'url', 'max:1000', new SafeExternalUrl],
            'thumbnail_file' => ['nullable', 'file', 'mimes:jpg,jpeg,png,webp', 'max:2048'],
            'thumbnail_url' => ['nullable', 'url', 'max:1000', new SafeExternalUrl],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'video_type.required' => 'Pilih jenis video YouTube (Video Panjang atau Shorts).',
            'title.required' => 'Judul video YouTube wajib diisi (maksimal 100 karakter).',
            'title.max' => 'Judul video YouTube maksimal 100 karakter.',
            'scheduled_at.required_if' => 'Tentukan tanggal dan jam tayang untuk mode penjadwalan YouTube.',
            'video_file.mimes' => 'Format video harus MP4, MOV, WebM, AVI, atau MKV.',
            'thumbnail_file.max' => 'Ukuran thumbnail maksimal 2 MB.',
        ];
    }
}
