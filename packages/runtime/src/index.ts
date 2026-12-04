export {
  AnimationSystem,
  computeFrameRect,
  evaluateEasing,
} from "./animation/AnimationSystem.js";
export type {
  ActiveTween,
  AnimFinishedEventPayload,
  AnimFrameEventPayload,
  AnimPlaybackMode,
  EasingName,
  FrameRect,
  SpriteAnimClip,
  SpriteAnimPlaybackState,
  SpritesheetConfig,
  TweenConfig,
  TweenFinishedEventPayload,
  TweenLoopMode,
  TweenProperty,
} from "./animation/types.js";

export {
  AudioManager,
  DEFAULT_AUDIO_BUSES,
  UnknownAudioBusError,
  UnknownSoundError,
  UnknownSoundStateError,
  type AudioManagerOptions,
  type AudioStateChangedPayload,
  type AudioTrackEndedPayload,
  type SoundTransitionOptions,
} from "./audio/AudioManager.js";
export {
  RecordingAudioBackend,
  type RecordedAudioCommand,
} from "./audio/RecordingAudioBackend.js";

export { EventBus, EventRecursionError, type EventHandler, type Unsubscribe } from "./core/EventBus.js";
export { createPrng, hash32 } from "./core/prng.js";
export {
  TickRateManager,
  type TickCallback,
  type TickRateConfig,
  type TickStepInfo,
} from "./core/TickRateManager.js";
export { TimerManager, type TimerHandle } from "./core/TimerManager.js";

export {
  InputManager,
  type CameraProjection,
  type InputApi,
  type InputFrame,
  type PointerState,
  type RawPointerEvent,
} from "./input/InputManager.js";

export {
  SimplePhysicsAdapter,
  type SimplePhysicsOptions,
} from "./physics/SimplePhysicsAdapter.js";

export {
  HeadlessPlatformAdapter,
  MemoryStorageAdapter,
  NullAudioBackend,
  NullPhysicsAdapter,
  type AudioBackend,
  type CollisionEvent,
  type PhysicsAdapter,
  type PlatformAdapter,
  type StorageAdapter,
} from "./platform/adapters.js";

export {
  SnapshotBuilder,
  type RenderAnimState,
  type RenderCamera,
  type RenderItem,
  type RenderItemBase,
  type RenderSnapshot,
  type SpriteRenderItem,
  type TextRenderItem,
  type TilingSpriteRenderItem,
  type ViewportConfig,
} from "./render/SnapshotBuilder.js";

export { Camera } from "./scene/Camera.js";
export { CoreSys } from "./scene/CoreSys.js";
export {
  CoreSysGrid,
  type CellAlign,
  type CoreSysGridConfig,
  type GridCell,
  type WorldPoint,
} from "./scene/CoreSysGrid.js";
export {
  CoreSysGridSeq,
  type CoreSysGridSeqConfig,
  type GridOrientation,
} from "./scene/CoreSysGridSeq.js";
export { Entity, type ColliderConfig } from "./scene/Entity.js";
export { EntitySprite, type NineSliceConfig } from "./scene/EntitySprite.js";
export { EntityText, type TextMode, type TextStyleConfig } from "./scene/EntityText.js";
export { EntityTilingSprite } from "./scene/EntityTilingSprite.js";
export { HierarchyCycleError, Node, type RenderSpace } from "./scene/Node.js";
export { Scene } from "./scene/Scene.js";
export {
  Sound,
  SoundBasic,
  SoundComplex,
  type SoundBasicOptions,
  type SoundComplexOptions,
  type SoundComplexStateConfig,
  type SoundTransitionMode,
} from "./scene/Sound.js";
export {
  Transform2D,
  composeLocalMatrix,
  decomposeMatrix2D,
  multiplyMatrix2D,
  type Matrix2D,
  type Transform2DData,
  type WorldTransform2D,
} from "./scene/Transform2D.js";

export { Script, type JsonValue, type ScriptConstructor } from "./scripting/Script.js";
export type {
  AudioApi,
  AudioPlayOptions,
  EventApi,
  InstantiateSceneOptions,
  PhysicsApi,
  PlatformApi,
  RaycastHit,
  SceneApi,
  ScriptContext,
  StorageApi,
  TimerApi,
} from "./scripting/ScriptContext.js";
export {
  MissingScriptError,
  ScriptHost,
  type ScriptHostDeps,
} from "./scripting/ScriptHost.js";

export {
  CyclicSceneInstanceError,
  InvalidOverridePathError,
  MissingAssetError,
  SchemaValidationError,
} from "./serialization/errors.js";
export {
  expandSceneInstance,
  findSceneInstanceCycle,
  mergeSerializedNodeOverride,
  type ExpandSceneInstanceOptions,
  type ExpandedSceneInstanceResult,
  type SceneResolver,
} from "./serialization/scene-instance.js";
export {
  buildSceneFromDocument,
  buildSceneInstanceRoot,
  parseProjectManifest,
  parseSceneDocument,
  type AssetEntry,
  type AssetType,
  type AudioBusConfig,
  type PathRegistryEntry,
  type ProjectManifest,
  type SceneBuildContext,
  type SceneDocument,
  type SerializedNode,
  type SerializedNodeType,
  type SerializedScriptBinding,
} from "./serialization/serializers.js";

export { Engine, type EngineOptions } from "./Engine.js";
