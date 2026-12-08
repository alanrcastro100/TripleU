/// <reference types="vite/client" />
import {
  ApartmentOutlined,
  AppstoreOutlined,
  BorderOutlined,
  CodeOutlined,
  DeleteOutlined,
  DeploymentUnitOutlined,
  ExportOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  FontSizeOutlined,
  PictureOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  RedoOutlined,
  SaveOutlined,
  SettingOutlined,
  SlidersOutlined,
  SoundOutlined,
  TableOutlined,
  UndoOutlined,
  VideoCameraOutlined,
} from "@ant-design/icons";
import type { CSSProperties, ReactNode } from "react";

export type EditorIconName =
  | "scene"
  | "sceneInstance"
  | "entity"
  | "sprite"
  | "tilingSprite"
  | "text"
  | "camera"
  | "coreSys"
  | "grid"
  | "sound"
  | "folder"
  | "folderOpen"
  | "code"
  | "project"
  | "save"
  | "undo"
  | "redo"
  | "play"
  | "export"
  | "settings"
  | "add"
  | "delete";

// Any custom `.svg` or `.png` placed in `apps/editor/src/assets/icons/<name>.(svg|png)`
// automatically overrides the built-in Ant Design fallback icon.
const customIconModules = import.meta.glob<string>(
  "../assets/icons/*.{svg,png}",
  { eager: true, import: "default" },
);

const customIconsByName = new Map<string, string>();
for (const [path, url] of Object.entries(customIconModules)) {
  const match = /\/([^/]+)\.(svg|png)$/i.exec(path);
  if (match) {
    customIconsByName.set(match[1]!, url);
  }
}

function renderFallbackIcon(name: EditorIconName): ReactNode {
  switch (name) {
    case "scene":
      return <ApartmentOutlined />;
    case "sceneInstance":
      return <DeploymentUnitOutlined />;
    case "entity":
      return <BorderOutlined />;
    case "sprite":
      return <PictureOutlined />;
    case "tilingSprite":
      return <AppstoreOutlined />;
    case "text":
      return <FontSizeOutlined />;
    case "camera":
      return <VideoCameraOutlined />;
    case "coreSys":
      return <SettingOutlined />;
    case "grid":
      return <TableOutlined />;
    case "sound":
      return <SoundOutlined />;
    case "folder":
      return <FolderOutlined />;
    case "folderOpen":
      return <FolderOpenOutlined />;
    case "code":
      return <CodeOutlined />;
    case "project":
      return <SlidersOutlined />;
    case "save":
      return <SaveOutlined />;
    case "undo":
      return <UndoOutlined />;
    case "redo":
      return <RedoOutlined />;
    case "play":
      return <PlayCircleOutlined />;
    case "export":
      return <ExportOutlined />;
    case "settings":
      return <SettingOutlined />;
    case "add":
      return <PlusOutlined />;
    case "delete":
      return <DeleteOutlined />;
  }
}

export interface EditorIconProps {
  readonly name: EditorIconName;
  readonly size?: number;
  readonly style?: CSSProperties;
}

export function EditorIcon({ name, size = 14, style }: EditorIconProps) {
  const customUrl = customIconsByName.get(name);
  if (customUrl) {
    return (
      <span
        role="img"
        aria-label={name}
        className="anticon"
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          verticalAlign: "-0.125em",
          ...style,
        }}
      >
        <img
          src={customUrl}
          alt={name}
          width={size}
          height={size}
          style={{
            display: "block",
            objectFit: "contain",
          }}
        />
      </span>
    );
  }
  return (
    <span className="anticon" style={style}>
      {renderFallbackIcon(name)}
    </span>
  );
}
