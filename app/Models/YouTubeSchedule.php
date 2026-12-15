<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class YouTubeSchedule extends Model
{
    use HasFactory;

    protected $table = 'youtube_schedules';

    protected $fillable = [
        'publication_slot_id',
        'content_item_id',
        'video_type',
        'title',
        'description',
        'tags',
        'category_id',
        'privacy_status',
        'made_for_kids',
        'playlist_id',
        'video_source',
        'thumbnail_source',
        'publish_mode',
        'status',
        'scheduled_at',
        'published_at',
        'yt_video_id',
        'permalink',
        'upload_session_uri',
        'upload_bytes_sent',
        'error_message',
        'created_by',
    ];

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'tags' => 'array',
            'video_source' => 'array',
            'thumbnail_source' => 'array',
            'made_for_kids' => 'boolean',
            'upload_bytes_sent' => 'integer',
            'scheduled_at' => 'datetime',
            'published_at' => 'datetime',
        ];
    }

    /**
     * Linked SPARC content item.
     */
    public function contentItem(): BelongsTo
    {
        return $this->belongsTo(ContentItem::class, 'content_item_id');
    }

    /**
     * User who initiated the upload/schedule request.
     */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
